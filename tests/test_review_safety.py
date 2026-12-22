"""Dashboard failure-path tests. All files, IPC endpoints and servers are fixtures."""
from datetime import date, datetime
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
import cache_cleanup
from collector import Collector
from headless_backend import HeadlessService, _format_ssh_row, _safe_ssh_connect_cmd
from heatmap_cache import HeatmapStore
import script_cleanup
from server_occupancy import classify_occupancy
import ssh_status_tray as ssh
from token_stats import _codex_detail_incremental, _zcode_events
from web_dashboard import Bridge, load_prefs
import web_rpc
import verify_build
from workbuddy_stats import WorkBuddyReader


class FileFixture(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parents[1]/'qa')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()


class UsageTests(FileFixture):
    def test_bad_cumulative_value_does_not_add_the_whole_session_again(self):
        path = self.root/'session.jsonl'
        events = [
            {'timestamp': datetime.now().astimezone().isoformat(),
             'payload': {'type': 'token_count', 'info': {
                 'total_token_usage': {'total_tokens': total},
                 'last_token_usage': {'total_tokens': 5}}}}
            for total in (10000, 'broken', False, 10007)
        ]
        path.write_text(''.join(json.dumps(e)+'\n' for e in events))
        result = _codex_detail_incremental(path, None, 1, path.stat().st_size)
        self.assertEqual(sum(result[8].values()), 12)
        self.assertEqual(result[2], path.stat().st_size)

    def test_invalid_workbuddy_identity_cannot_stop_other_records(self):
        folder = self.root/'projects'
        folder.mkdir()
        row = {'type': 'message', 'role': 'assistant', 'timestamp': datetime.now().isoformat(),
               'providerData': {'usage': {'totalTokens': 12}}}
        (folder/'sample.jsonl').write_text(''.join(json.dumps(dict(row, id=key)) + '\n'
                                                   for key in (['invalid'], {'bad': 1}, 'ok')))
        data, _, _ = WorkBuddyReader(self.root).read(date.today())
        self.assertEqual(sum(data.values()), 12)

    def test_database_uri_with_hash_and_one_invalid_timestamp(self):
        path = self.root/'usage #1.db'
        conn = sqlite3.connect(path)
        try:
            conn.execute("CREATE TABLE turn_usage(started_at, completed_at, computed_total_tokens)")
            conn.executemany("INSERT INTO turn_usage VALUES (?, NULL, ?)",
                             [('invalid', 11), (int(time.time()*1000), 42)])
            conn.commit()
        finally:
            conn.close()
        self.assertEqual(sum(_zcode_events(path, date.today()).values()), 42)

    def test_periodic_history_recheck_survives_restart(self):
        from datetime import timedelta
        from heatmap_cache import HEATMAP_DAYS
        from token_stats import DailyTokenStats
        path = self.root/'heat.json'
        reader = MagicMock()
        reader.read.return_value = DailyTokenStats((), True, True)
        for interval, expected in ((0, HEATMAP_DAYS), (1, 4), (7, HEATMAP_DAYS)):
            store = HeatmapStore(path, lambda: reader)
            store.read(date.today() + timedelta(days=interval))
            self.assertEqual(reader.read.call_args.kwargs['days'], expected)

    def test_v3_history_remains_visible_until_backfill(self):
        path = self.root/'cache.json'
        day = date.today().isoformat()
        path.write_text(json.dumps({'version': 3, 'days': {day: {'opencode': 500}}}))
        store = HeatmapStore(path, read_only=True)
        self.assertTrue(store.needs_backfill())
        self.assertEqual(store.snapshot()['total'], 500)


class SafetyTests(FileFixture):
    def test_hardlinks_skipped_during_both_scans_and_handle_recheck(self):
        root = self.root/'cache'
        root.mkdir()
        file = root/'one.tmp'
        file.write_text('unchanged')
        old = time.time() - 900000
        os.utime(file, (old, old))
        plan = script_cleanup.scan_script(_roots=[('user', root)], _running=set())
        (self.root/'peer').hardlink_to(file)
        self.assertEqual(cache_cleanup.scan_temp(_root=root)['items'], [])
        self.assertEqual(script_cleanup.scan_script(_roots=[('user', root)], _running=set())['items'], [])
        self.assertEqual(script_cleanup.execute_script(plan, _running=set())['skipped'], 1)
        self.assertEqual(file.read_text(), 'unchanged')

    def test_link_in_ancestor_is_not_an_allowed_cleanup_root(self):
        parent = self.root/'profile'
        root = parent/'Temp'
        root.mkdir(parents=True)
        (root/'one.tmp').write_text('preserve')
        original = Path.lstat

        def lstat(path):
            if path == parent:
                return SimpleNamespace(st_mode=original(path).st_mode, st_file_attributes=cache_cleanup.REPARSE)
            return original(path)

        with patch.object(Path, 'lstat', lstat):
            plan = script_cleanup.scan_script(_roots=[('user', root)], _running=set())
            self.assertEqual(plan['items'], [])
            self.assertEqual(plan['errors'], 1)

    def test_bad_preferences_and_invalid_callback_arguments(self):
        prefs = self.root/'ui.json'
        prefs.write_text('{"shadePins":[[],{}],"theme":"light"}')
        with patch('web_dashboard.PREFS', prefs):
            self.assertEqual(load_prefs()['theme'], 'light')
            self.assertEqual(load_prefs()['shadePins'], ['lowest', 'ssh'])
            bridge = Bridge(MagicMock(), preview=True)
            for command, args in (('prefs', {'shadePins': [[], {}]}), ('prefs', {'compact': 1}),
                                  ('refresh', []), ('ssh_check', {'id': 'primary'})):
                with self.assertRaises(ValueError):
                    bridge.action(command, args)
            bridge._backend.call.assert_not_called()


class ServerTests(FileFixture):
    def test_bad_workload_metadata_is_unknown(self):
        for field, value in (('mem_mb', 'bad'), ('mem_mb', float('inf')), ('count', {}),
                             ('count', -1), ('count', True), ('name', [])):
            item = {'name': 'python.exe', 'mem_mb': 750, 'count': 2}
            item[field] = value
            self.assertEqual(classify_occupancy({'ok': True, 'workloads': [item]})['status'], 'unknown')

    def test_single_process_and_title_redacted_before_persistence(self):
        value = {'workloads': {'cmd': 'test --password private_word', 'title': 'token=private_word'}}
        clean = ssh.sanitize_metrics(value)
        self.assertNotIn('private_word', repr(clean))
        self.assertIn('private_word', repr(value))

    def test_malformed_ssh_cache_does_not_break_snapshots_or_change_clipboard_target(self):
        cfg = ssh.normalize_config({'host': 'example.test', 'user': 'test'})
        data = dict(ssh_ok=True, tcp_ok=True, state='ok', timestamp=time.time(), tcp_ms=[],
                    tcp_host=['bad'], tcp_port=8000, ssh_ms='abc', target_id=ssh.target_id(cfg))
        with patch.object(ssh, 'read_state', return_value=data):
            row = _format_ssh_row(SimpleNamespace(api=ssh, id='primary', cfg=cfg))
            self.assertTrue(row['online'])
            self.assertEqual(row['connect_cmd'], 'ssh test@example.test')
            self.assertIsNone(row['login']['ms'])
            data['timestamp'] += 3600
            self.assertFalse(_format_ssh_row(SimpleNamespace(api=ssh, id='primary', cfg=cfg))['online'])
        self.assertEqual(_safe_ssh_connect_cmd({'ssh_alias': 'bad;command'}, '', 22), '')

    def test_preview_does_not_create_ssh_runtime_or_connect(self):
        with patch.dict(vars(ssh)), patch.object(Collector, 'start_workers') as start:
            service = HeadlessService(start_collectors=False, preview=True, ssh_directory=self.root/'ssh')
            try:
                self.assertFalse((self.root/'ssh').exists())
                with self.assertRaisesRegex(ValueError, '预览'):
                    service.dispatch('ssh_check', {'id': 'primary'})
                self.assertEqual(service.snapshot()['ssh'][0]['state'], '待配置')
                start.assert_not_called()
            finally:
                service.close()

    def test_no_default_connection_and_only_valid_edit_starts_collection(self):
        with patch.dict(vars(ssh)), patch.object(Collector, 'start_workers') as start:
            service = HeadlessService(start_collectors=False, configure_config=False, readers={})
            try:
                service._init_ssh(self.root/'ssh', True)
                start.assert_not_called()
                service.dispatch('ssh_save', {'id': 'primary', 'config': {'host': 'example.test', 'user': 'test'}})
                start.assert_called_once()
            finally:
                service.close()

    def test_temporary_config_read_failure_retries_unchanged_file(self):
        cfg = ssh.normalize_config({})
        target = self.root/'config.json'
        with patch.object(ssh, 'CONFIG_PATH', target), patch.object(ssh, 'log'):
            collector = Collector(ssh, cfg)
            target.write_text(json.dumps(dict(cfg, display_name='New')))
            with patch.object(ssh, 'read_json', return_value=None):
                self.assertFalse(collector.reload_config())
            self.assertTrue(collector.reload_config())
            self.assertEqual(collector.cfg['display_name'], 'New')
            collector.close()


class BuildTests(unittest.TestCase):
    def test_verify_rejects_bad_candidate(self):
        report = dict.fromkeys(verify_build.REQUIRED, True)
        report.update(horizontal_overflow=False, errors=[])
        verify_build.validate(report)
        for key, value in (('errors', ['tokens']), ('backend_alive', False),
                           ('horizontal_overflow', True), ('ready', 1), ('trend_checks', None)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                verify_build.validate({**report, key: value})


class PipeTests(unittest.TestCase):
    def test_notification_preceding_ready_is_buffered_and_disconnect_rejects_calls(self):
        parent, child, process = MagicMock(), MagicMock(), MagicMock()
        parent.recv_bytes.side_effect = [b'{"event":"show"}', b'{"ready":true}', EOFError()]
        with patch('web_rpc.Pipe', return_value=(parent, child)), \
                patch('web_rpc.os.set_handle_inheritable'), patch('web_rpc.subprocess.Popen', return_value=process):
            backend = web_rpc.Backend()
            self.assertEqual(backend.events.get(timeout=2), 'show')
            self.assertEqual(backend.events.get(timeout=2), 'backend_closed')
            with self.assertRaisesRegex(OSError, '关闭'):
                backend.call('snapshot')
            backend.close()
        child.close.assert_called_once()
        parent.close.assert_called_once()

    def test_spawn_failure_releases_both_ends(self):
        parent, child = MagicMock(), MagicMock()
        with patch('web_rpc.Pipe', return_value=(parent, child)), \
                patch('web_rpc.os.set_handle_inheritable'), \
                patch('web_rpc.subprocess.Popen', side_effect=OSError('failed')), self.assertRaises(OSError):
            web_rpc.Backend()
        child.close.assert_called_once()
        parent.close.assert_called_once()

    def test_wrong_shape_handshake_cannot_be_ready(self):
        connection = MagicMock()
        connection.recv_bytes.return_value = b'[]'
        with self.assertRaises(ValueError):
            web_rpc.recv_json(connection)


if __name__ == '__main__':
    unittest.main()
