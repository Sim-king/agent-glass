"""Private JSON pipe between the WebView2 host and its collector child."""
import json
from multiprocessing import Pipe
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time


def send_json(connection, payload):
    connection.send_bytes(json.dumps(payload, ensure_ascii=False, allow_nan=False).encode('utf-8'))


def recv_json(connection):
    payload = json.loads(connection.recv_bytes().decode('utf-8'))
    if not isinstance(payload, dict):
        raise ValueError('后台消息格式无效')
    return payload


class Backend:
    def __init__(self, preview=False):
        self._lock = threading.Lock()
        self._pending = {}
        self._serial = 0
        self.events = queue.Queue()
        self.closed = False
        self._disconnected = False
        self._connection, child = Pipe(duplex=True)
        try:
            try:
                self._start_process(child.fileno(), preview)
            finally:
                child.close()
            self.existing = self._handshake()
            if not self.existing:
                threading.Thread(target=self._receive, name='web-backend-pipe', daemon=True).start()
        except BaseException:
            # A child that never completes startup may own the single-instance lock.
            self._connection.close()
            self._stop_child()
            raise

    def _start_process(self, handle, preview):
        startup = subprocess.STARTUPINFO()
        startup.lpAttributeList = {'handle_list': [handle]}
        args = [sys.executable]
        if not getattr(sys, 'frozen', False):
            args.append(str(Path(__file__).with_name('web_dashboard.py')))
        args.extend(['--web-backend', str(handle), str(os.getpid()), str(int(preview))])
        os.set_handle_inheritable(handle, True)
        try:
            self.process = subprocess.Popen(
                args, startupinfo=startup, close_fds=True, creationflags=subprocess.CREATE_NO_WINDOW
            )
        finally:
            os.set_handle_inheritable(handle, False)

    def _handshake(self):
        # A fast collector can send a notification before the ready message.
        deadline = time.monotonic() + 25
        while (remaining := deadline - time.monotonic()) > 0 and self._connection.poll(remaining):
            message = recv_json(self._connection)
            if message.get('ready') is True:
                return False
            if message.get('existing') is True:
                return True
            if 'event' not in message:
                raise OSError('采集后台启动响应无效')
            self.events.put(message['event'])
        raise OSError('采集后台启动超时')

    def _stop_child(self):
        process = getattr(self, 'process', None)
        if process is None:
            return
        try:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            pass

    def _receive(self):
        try:
            while not self.closed:
                message = recv_json(self._connection)
                if 'event' in message:
                    self.events.put(message['event'])
                    continue
                number = message.get('id')
                if type(number) is not int:
                    raise ValueError('后台消息缺少请求编号')
                with self._lock:
                    future = self._pending.pop(number, None)
                if future is not None:
                    future.put(message)
        except (EOFError, OSError, ValueError):
            pass
        finally:
            with self._lock:
                self._disconnected = True
                for future in self._pending.values():
                    future.put({'error': '采集后台已退出'})
                self._pending.clear()
            if not self.closed:
                self.events.put('backend_closed')

    def call(self, command, args=None, timeout=15):
        with self._lock:
            if self.closed or self._disconnected or self.existing:
                raise OSError('后台已关闭')
            self._serial += 1
            number = self._serial
            future = queue.Queue(maxsize=1)
            self._pending[number] = future
            try:
                send_json(self._connection, {'id': number, 'command': command, 'args': {} if args is None else args})
            except Exception:
                self._pending.pop(number, None)
                raise
        try:
            reply = future.get(timeout=timeout)
        except queue.Empty:
            with self._lock:
                self._pending.pop(number, None)
            raise OSError('后台响应超时，请稍后刷新') from None
        if 'error' in reply:
            raise OSError(reply['error'] or '后台处理失败')
        return reply.get('result')

    def close(self):
        if self.closed:
            return
        if not self.existing and not self._disconnected:
            try:
                self.call('quit', timeout=3)
            except (OSError, EOFError):
                pass
        self.closed = True
        self._connection.close()
        try:
            self.process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            self._stop_child()
