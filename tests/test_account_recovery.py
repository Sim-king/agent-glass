"""Offline reproduction of account changes and service errors."""
from datetime import datetime, timezone
import io
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import MagicMock, patch

import proxy_test_guard  # noqa: F401
from headless_backend import HeadlessService
import monitor


def limits(remaining):
    return monitor.Limits((monitor.Meter("7 天", 100 - remaining, None),),
                          "Codex", datetime.now(timezone.utc))


class CodexQuotaTests(unittest.TestCase):
    def test_rpc_errors_never_expose_raw_response(self):
        for code, expected in (
            ("401 Unauthorized", "重新登录"), ("token_revoked", "重新登录"),
            ("refresh_token_reused", "重新登录"), ("403 Forbidden", "权限"),
            ("429 Too Many Requests", "频繁"), ("502 Bad Gateway", "暂时"),
            ("unexpected error", "网络"),
        ):
            proc = MagicMock()
            error = {"message": code + "\nbody={private-response} Authorization: Bearer sensitive"}
            proc.stdout = io.StringIO('{"id":1,"result":{}}\n' + json.dumps({"id": 2, "error": error}) + '\n')
            with self.subTest(code=code), patch('monitor.find_codex', return_value='codex.exe'), \
                    patch('monitor.subprocess.Popen', return_value=proc):
                with self.assertRaises(RuntimeError) as raised:
                    monitor.read_codex()
                message = str(raised.exception)
                self.assertIn(expected, message)
                self.assertNotIn('private-response', message)
                self.assertNotIn('sensitive', message)
                self.assertTrue(proc.stdout.closed)
                proc.stdin.close.assert_called_once()

    def test_eof_is_reported_without_waiting_for_timeout(self):
        proc = MagicMock()
        proc.stdout = io.StringIO('{"id": 1, "result": {}}\n')
        with patch('monitor.find_codex', return_value='codex.exe'), \
                patch('monitor.subprocess.Popen', return_value=proc):
            with self.assertRaisesRegex(RuntimeError, '提前退出'):
                monitor.read_codex(timeout=1)

    def test_invalid_percent_and_foreign_limit_are_not_real_quota(self):
        for invalid in (float('nan'), float('inf'), True, 'NaN', 10**400):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                monitor.parse_codex({'rateLimits': {'primary': {'usedPercent': invalid}}})
        with self.assertRaises(ValueError):
            monitor.parse_codex({'rateLimitsByLimitId': {'other': {'primary': {'usedPercent': 50}}}})
        result = monitor.parse_codex({'rateLimits': {'primary': {
            'usedPercent': 5, 'resetsAt': 10**500, 'windowDurationMins': float('inf')}}})
        self.assertEqual(result.meters[0].remaining, 95)
        self.assertIsNone(result.meters[0].resets_at)

    def service(self, **kwargs):
        service = HeadlessService(start_collectors=False, configure_config=False, **kwargs)
        self.addCleanup(service.close)
        return service

    def wait_idle(self, service):
        end = time.monotonic() + 2
        while service._refresh_tasks.active and time.monotonic() < end:
            time.sleep(.005)
        self.assertFalse(service._refresh_tasks.active)

    def test_revoked_identity_clears_cache_alerts_and_manual_retry_recovers(self):
        events = []
        fetch = MagicMock(return_value=limits(80))
        service = self.service(readers={'codex': fetch}, on_event=events.append)
        service._on_result('codex', limits(3), '')
        service._on_result('codex', None, 'network')
        self.assertEqual(service.snapshot()['quotas']['codex']['meters'][0]['remaining'], 3)
        service._on_result('codex', None, monitor.CODEX_LOGIN_REQUIRED)
        snap = service.snapshot()
        self.assertTrue(snap['quotas']['codex']['login_required'])
        self.assertEqual(snap['quotas']['codex']['meters'], [])
        self.assertIsNone(snap['quotas']['codex']['updated_ts'])
        self.assertNotIn('3%', snap['sections']['codex']['summary'])
        service.refresh(force=False)
        fetch.assert_not_called()
        self.assertFalse(service.snapshot()['refreshing'])
        service.dispatch('refresh', {'source': 'codex'})
        self.wait_idle(service)
        self.assertEqual(len(events), 1, 'do not send a recovery notification for the previous login')
        self.assertEqual(service.snapshot()['quotas']['codex']['meters'][0]['remaining'], 80)
        self.assertFalse(service.snapshot()['quotas']['codex']['login_required'])

    def test_login_file_replacement_unblocks_poll_and_discard_in_flight_old_data(self):
        with patch('monitor.read_codex', return_value=limits(65)) as reader, \
                patch('monitor.codex_login_stamp', return_value=(10, 1)) as stamp:
            service = self.service()
            def poll():
                service.refresh(force=False, sources={'codex'})
                self.wait_idle(service)
                return service.snapshot()['quotas']['codex']
            self.assertTrue(poll()['meters'])
            service._on_result('codex', None, monitor.CODEX_LOGIN_REQUIRED)
            self.assertFalse(poll()['meters'])
            reader.assert_called_once()
            stamp.return_value = (11, 1)
            self.assertTrue(poll()['meters'])
            def change_during_request():
                stamp.return_value = (12, 2)
                return limits(1)
            reader.side_effect = change_during_request
            self.assertEqual(poll()['error'], monitor.CODEX_SWITCHED)
            self.assertFalse(service.snapshot()['quotas']['codex']['meters'])
            reader.side_effect = None
            self.assertTrue(poll()['meters'])

    def test_retry_after_cooldown_while_other_sources_continue(self):
        fetch, local = MagicMock(return_value=limits(65)), MagicMock(return_value=None)
        service = self.service(readers={'codex': fetch, 'tokens': local})
        service._on_result('codex', None, monitor.CODEX_LOGIN_REQUIRED)
        service.refresh(force=False)
        self.wait_idle(service)
        self.assertEqual((fetch.call_count, local.call_count), (0, 1))
        service._codex_retry_at = time.monotonic() - 1
        service.refresh(force=False)
        self.wait_idle(service)
        self.assertEqual((fetch.call_count, local.call_count), (1, 2))

    def test_new_key_reloads_only_changed_source_after_in_flight_request(self):
        started, release, reloaded = threading.Event(), threading.Event(), threading.Event()
        events = []

        def read():
            if not started.is_set():
                started.set()
                release.wait(2)
                return limits(1)
            reloaded.set()
            return limits(87)

        other = MagicMock()
        service = self.service(readers={'opencode': read, 'deepseek': other}, on_event=events.append)
        service.refresh(sources={'opencode'})
        self.assertTrue(started.wait(1))
        try:
            with patch('monitor.save_credentials'), patch('monitor.load_go_key'), patch('monitor.load_deepseek_key'):
                service.dispatch('save_credentials', {'go_key': 'new'})
            self.assertEqual(service.snapshot()['quotas']['opencode']['meters'], [])
        finally:
            release.set()
        self.assertTrue(reloaded.wait(1))
        self.wait_idle(service)
        self.assertEqual(service.snapshot()['quotas']['opencode']['meters'][0]['remaining'], 87)
        other.assert_not_called()
        self.assertEqual(events, [])

    def test_bad_existing_config_is_preserved(self):
        with tempfile.TemporaryDirectory() as path, patch('monitor.CONFIG_FILE', Path(path)/'sample.json'), \
                patch('monitor._dpapi', return_value=b'encrypted'):
            monitor.CONFIG_FILE.write_bytes(b'{broken')
            with self.assertRaisesRegex(ValueError, '取消保存'):
                monitor.save_credentials('first')
            self.assertEqual(monitor.CONFIG_FILE.read_bytes(), b'{broken')

    def test_key_pair_is_validated_and_encrypted_before_single_commit(self):
        with tempfile.TemporaryDirectory() as path, patch('monitor.APP_DIR', Path(path)), \
                patch('monitor.CONFIG_FILE', Path(path)/'sample.json'):
            monitor.save_config({'existing': 1})
            with self.assertRaises(ValueError):
                monitor.save_credentials('first', 'secret\nheader')
            self.assertEqual(monitor.load_config(), {'existing': 1})
            with patch('monitor._dpapi', side_effect=[b'encrypted', OSError('encryption failed')]):
                with self.assertRaises(OSError):
                    monitor.save_credentials('first', 'second')
            self.assertEqual(monitor.load_config(), {'existing': 1})
            with patch('monitor._dpapi', return_value=b'encrypted'), \
                    patch('monitor.save_config', wraps=monitor.save_config) as save:
                monitor.save_credentials('first', 'second')
                save.assert_called_once()
            self.assertEqual(set(monitor.load_config()), {'go_key', 'deepseek_key', 'existing'})
            self.assertNotIn('first', monitor.CONFIG_FILE.read_text())


if __name__ == '__main__':
    unittest.main()
