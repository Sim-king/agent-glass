"""Regression cases use synthetic records, no accounts or running servers."""
from datetime import date, datetime, timedelta
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

import proxy_test_guard  # noqa: F401
from antigravity_stats import AntigravityReader, generation
from headless_backend import HeadlessService
from heatmap_cache import HEATMAP_DAYS, HeatmapStore, source_failures
from test_model_usage import blob, sample
from token_stats import DailyTokenStats, DayTokens, _codex_detail_incremental
from workbuddy_stats import WorkBuddyReader


class UsageRegressionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.today = date(2026, 12, 14)
        self.day = self.today - timedelta(days=1)
        self.path = self.root / 'history.json'

    def stats(self, tokens, error=''):
        return DailyTokenStats(
            (DayTokens(self.day, codex=tokens, workbuddy=2000),),
            codex_available=True, opencode_available=True, harness_available=True,
            workbuddy_available=True, antigravity_available=True, codex_error=error,
        )

    def test_large_attachment_skipped_without_losing_usage(self):
        # Above the old 16 MiB cap, with an unused field before the usage.
        payload = sample()
        self.assertEqual(payload[1], len(payload)-2)
        record = blob(1, blob(3, bytes(16 * 1024 * 1024)) + payload[2:])
        self.assertEqual(generation(record)[2:], (37, b'id'))

    def test_oversize_row_does_not_drop_neighbor_or_silently_disappear(self):
        folder = self.root / 'conversations'
        folder.mkdir()
        conn = sqlite3.connect(folder / 'sample.db')
        try:
            conn.execute('CREATE TABLE gen_metadata(idx INTEGER, data BLOB)')
            conn.executemany('INSERT INTO gen_metadata VALUES (?,?)',
                             [(1, sample()), (2, bytes(1025)), (3, sample())])
            conn.commit()
        finally:
            conn.close()
        with patch('antigravity_stats.MAX_BLOB', 1024):
            daily, _, _, error = AntigravityReader(self.root).read(date.today())
        self.assertEqual(sum(daily.values()), 37)
        self.assertIn('超过', error)

    def test_failed_nonzero_read_cannot_replace_finalized_counts(self):
        reader = MagicMock()
        reader.read.return_value = self.stats(5000)
        store = HeatmapStore(self.path, lambda: reader)
        store.read(self.today)
        reader.read.return_value = self.stats(1200, 'one log failed')
        store.read(self.today)
        overlay = [{'day': str(self.day), 'codex': 0, 'workbuddy': 2000, 'total': 2000}]
        self.assertEqual(store.snapshot(overlay, self.today)['total'], 7000)
        restored = HeatmapStore(self.path, lambda: reader)
        self.assertTrue(restored.needs_backfill(self.today))
        self.assertEqual(restored.snapshot(today=self.today)['pending'], ['codex'])
        self.assertEqual(restored.snapshot(today=self.today)['total'], 7000)
        reader.read.return_value = self.stats(1500)
        self.assertEqual(restored.read(self.today)['total'], 3500)
        self.assertFalse(restored.needs_backfill(self.today))

    def test_retry_backoff_and_no_full_read_on_incremental_failure(self):
        reader = MagicMock()
        reader.read.return_value = self.stats(5000)
        store = HeatmapStore(self.path, lambda: reader)
        store.read(self.today)
        self.assertEqual(reader.read.call_args.kwargs['days'], HEATMAP_DAYS)
        reader.read.return_value = self.stats(1200, 'failed')
        tomorrow = self.today + timedelta(days=1)
        with patch('heatmap_cache.time.monotonic', return_value=1000) as clock:
            store.read(tomorrow)
            for t in (1030, 1060, 1090):
                clock.return_value = t
                self.assertFalse(store.due(today=tomorrow))
            self.assertTrue(store.due(today=tomorrow, force=True))
            clock.return_value = 1301
            self.assertTrue(store.due(today=tomorrow))
            store.read(tomorrow)
            self.assertLessEqual(reader.read.call_args.kwargs['days'], 4)
            clock.return_value = 1602
            self.assertFalse(store.due(today=tomorrow))
            reader.read.return_value = self.stats(5000)
            store.read(tomorrow)
            self.assertFalse(store.due(today=tomorrow))

    def test_v2_counts_preserved_until_rebuilt_and_preview_never_writes(self):
        self.path.write_text(json.dumps({
            'version': 2, 'built_until': str(self.day),
            'days': {str(self.day): {'codex': 1000}},
        }), encoding='utf-8')
        reader = MagicMock()
        reader.read.return_value = self.stats(6000)
        store = HeatmapStore(self.path, lambda: reader, read_only=True)
        self.assertTrue(store.needs_backfill(self.today))
        self.assertEqual(store.snapshot(today=self.today)['total'], 1000)
        self.assertEqual(store.read(self.today)['total'], 8000)
        self.assertEqual(reader.read.call_args.kwargs['days'], HEATMAP_DAYS)
        self.assertEqual(json.loads(self.path.read_text(encoding='utf-8'))['version'], 2)

    def test_persistence_error_retries_without_losing_snapshot(self):
        reader = MagicMock()
        reader.read.return_value = self.stats(5000)
        store = HeatmapStore(self.path, lambda: reader)
        with patch.object(store, '_persist', side_effect=PermissionError('test')):
            with self.assertRaises(PermissionError):
                store.read(self.today)
        self.assertTrue(store.needs_backfill(self.today))
        self.assertFalse(store.due(today=self.today))
        self.assertEqual(store.snapshot(today=self.today)['total'], 7000)
        store.read(self.today)
        self.assertFalse(store.needs_backfill(self.today))
        self.assertTrue(self.path.is_file())

    def test_missing_optional_source_distinct_from_read_error(self):
        stats = SimpleNamespace(opencode_error='未找到 ZCode 记录；OpenCode：读取失败')
        self.assertEqual(source_failures(stats), ({'zcode', 'opencode'}, {'opencode'}))
        reader = MagicMock()
        reader.read.return_value = SimpleNamespace(days=(), workbuddy_available=False,
                                                  workbuddy_error='未找到 WorkBuddy 本机记录')
        store = HeatmapStore(self.path, lambda: reader)
        store.read(self.today)
        self.assertFalse(store.needs_backfill(self.today))

    def test_same_size_and_rewritten_tail_reparse_both_logs(self):
        first = json.dumps({'type': 'turn_context', 'payload': {'model': 'x' * 70}})
        timestamp = datetime.now().astimezone().isoformat()
        def log(amount):
            usage = {'total_tokens': amount}
            return first + '\n' + json.dumps({
                'timestamp': timestamp, 'payload': {'type': 'token_count', 'info': {
                    'total_token_usage': usage, 'last_token_usage': usage}},
            }) + '\n'
        path = self.root / 'rollout.jsonl'
        cached = None
        for tick, n in enumerate((1000, 2000, 3000)):
            path.write_text(log(n) + ('{}\n' if tick == 2 else ''), encoding='utf-8')
            cached = _codex_detail_incremental(path, cached, tick, path.stat().st_size)
            self.assertEqual(sum(cached[8].values()), n)
        folder = self.root / 'projects'
        folder.mkdir()
        buddy = WorkBuddyReader(self.root)
        path = folder / 'buddy.jsonl'
        for tick, n in enumerate((1000, 2000, 3000)):
            row = {'type': 'message', 'role': 'assistant', 'timestamp': timestamp, 'id': '1',
                   'providerData': {'usage': {'totalTokens': n}}}
            path.write_text(first + '\n' + json.dumps(row) + '\n' + ('{}\n' if tick == 2 else ''), encoding='utf-8')
            stamp = time.time() + tick
            os.utime(path, (stamp, stamp))
            self.assertEqual(sum(buddy.read(date.today())[0].values()), n)

    def test_existing_session_and_login_warning_count_as_online(self):
        api = MagicMock()
        api.cache_matches.return_value = True
        api.read_state.return_value = {
            'timestamp': time.time(), 'history_metric': 'session_response',
            'ssh_ok': True, 'login_ok': False, 'state': 'ok',
        }
        cfg = {'interval_seconds': 10, 'ssh_timeout_seconds': 5, 'metrics_enabled': False,
               'port': 22, 'host': 'example.test', 'display_name': 'A'}
        profile = SimpleNamespace(id='A', cfg=cfg, api=api, backend=SimpleNamespace(_balloon_queue=None))
        svc = HeadlessService(start_collectors=False, configure_config=False, readers={})
        try:
            svc._profiles = SimpleNamespace(profiles=[profile])
            snap = svc.snapshot()
            self.assertTrue(snap['ssh'][0]['online'])
            self.assertTrue(snap['ssh'][0]['login_warning'])
            self.assertEqual(snap['sections']['ssh']['badge'], '1/1 在线 · 1 台登录异常')
        finally:
            svc._profiles = None
            svc.close()
