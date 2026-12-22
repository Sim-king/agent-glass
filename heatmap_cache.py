"""Persistent 26-week (6-month) daily token heatmap cache and live overlay."""
from __future__ import annotations

from datetime import date, datetime, timedelta
import json
import math
import os
from pathlib import Path
import tempfile
import threading
import time
from typing import Any, Callable

from token_stats import TokenStatsReader
from user_data import data_root

HEATMAP_WEEKS = 26
HEATMAP_DAYS = HEATMAP_WEEKS * 7
CACHE_VERSION = 4
FULL_RECHECK_DAYS = 7
RETRY_MIN_SECONDS = 300
RETRY_MAX_SECONDS = 3600

_AGENT_KEYS = ('codex', 'workbuddy', 'zcode', 'opencode', 'harness', 'antigravity')


def _day_to_dict(day_tokens: Any) -> dict[str, Any]:
    return {
        'day': str(day_tokens.day),
        'total': int(day_tokens.total),
        'codex': int(day_tokens.codex),
        'workbuddy': int(day_tokens.workbuddy),
        'zcode': int(day_tokens.zcode),
        'opencode': int(day_tokens.opencode_agent),
        'harness': int(day_tokens.harness),
        'antigravity': int(day_tokens.antigravity),
    }


def _safe_nonneg_int(val: Any, fallback: int = 0) -> int:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return fallback
    try:
        if isinstance(val, float) and not math.isfinite(val):
            return fallback
        if val < 0:
            return fallback
        return int(val)
    except (ValueError, TypeError, OverflowError):
        return fallback


def _normalize_day_entry(raw: dict[str, Any], day_str: str) -> dict[str, Any]:
    entry: dict[str, Any] = {'day': day_str}
    agent_sum = 0
    for key in _AGENT_KEYS:
        n = _safe_nonneg_int(raw.get(key, 0), 0)
        entry[key] = n
        agent_sum += n
    total = _safe_nonneg_int(raw.get('total', agent_sum), agent_sum)
    entry['total'] = max(total, agent_sum)
    return entry


def source_failures(stats: Any) -> tuple[set[str], set[str]]:
    """Return unavailable sources (including absent apps) and actual read errors."""
    failed, errors = set(), set()
    for key in _AGENT_KEYS:
        attr = 'opencode' if key == 'zcode' else key
        if not getattr(stats, attr + '_available', True):
            failed.add(key)
        message = str(getattr(stats, attr + '_error', '') or '')
        for part in message.split('；'):
            part = part.strip()
            if not part:
                continue
            if attr == 'opencode':
                # These readers share one error string, but not their totals.
                owner = part.removeprefix('未找到 ').split('：', 1)[0].lower()
                if owner.startswith(('zcode', 'opencode')) and not owner.startswith(key):
                    continue
            failed.add(key)
            if not part.startswith('未找到'):
                errors.add(key)
    return failed, errors


def _merge_day(previous, fresh, failed):
    """Only successful reads may revise an existing source's value downwards."""
    if not previous or not failed:
        return fresh
    merged = dict(fresh)
    for key in failed:
        merged[key] = max(fresh[key], previous.get(key, 0))
    merged['total'] = fresh['total'] + sum(merged[key] - fresh[key] for key in failed)
    return merged


def _iso_day(value):
    try:
        return date.fromisoformat(value).isoformat()
    except (ValueError, TypeError):
        return ''


def compute_streak(days_map: dict[date, int], today: date) -> int:
    """Count consecutive active days ending at today (or yesterday if today is still 0)."""
    cursor = today if days_map.get(today, 0) > 0 else today - timedelta(days=1)
    streak = 0
    while days_map.get(cursor, 0) > 0:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


class HeatmapStore:
    """Stores finalized historical day totals on disk and overlays live recent 7 days."""

    def __init__(
        self,
        cache_path: Path | None = None,
        reader_factory: Callable[[], TokenStatsReader] | None = None,
        *,
        read_only: bool = False,
    ) -> None:
        self.cache_path = Path(cache_path) if cache_path is not None else (data_root() / 'heatmap_cache_v1.json')
        self._reader_factory = reader_factory or TokenStatsReader
        self._read_only = bool(read_only)
        self._lock = threading.Lock()
        self._days: dict[str, dict[str, Any]] = {}
        self._built_until = ''
        self._loaded_from_disk = False
        self._pending: dict[str, str] = {}
        self._scanned_until = ''
        self._last_full_scan = ''
        self._retry_at = 0.0
        self._failures = 0
        self._retry_reader = None
        self._write_pending = False
        self._load()

    def _backup_corrupt_cache(self) -> None:
        if self._read_only or not self.cache_path.is_file():
            return
        try:
            backup = self.cache_path.with_name(self.cache_path.name + '.corrupt')
            os.replace(self.cache_path, backup)
        except OSError:
            pass

    def _load(self) -> None:
        try:
            raw = json.loads(self.cache_path.read_text(encoding='utf-8-sig'))
        except FileNotFoundError:
            return
        except (OSError, ValueError, UnicodeError, OverflowError):
            self._backup_corrupt_cache()
            return
        if not isinstance(raw, dict):
            self._backup_corrupt_cache()
            return
        if raw.get('version') not in (2, 3, CACHE_VERSION):
            return
        days = raw.get('days')
        if isinstance(days, dict):
            loaded: dict[str, dict[str, Any]] = {}
            for day_str, item in days.items():
                if not isinstance(day_str, str) or not isinstance(item, dict):
                    continue
                try:
                    date.fromisoformat(day_str)
                except ValueError:
                    continue
                loaded[day_str] = _normalize_day_entry(item, day_str)
            self._days = loaded
        # Keep existing counts visible during the first full read with the new parser.
        if raw.get('version') == CACHE_VERSION:
            self._built_until = _iso_day(raw.get('built_until'))
            self._scanned_until = _iso_day(raw.get('scanned_until')) or self._built_until
            self._last_full_scan = _iso_day(raw.get('last_full_scan'))
            pending = raw.get('pending')
            if isinstance(pending, dict):
                self._pending = {k: _iso_day(v) for k, v in pending.items()
                                 if k in _AGENT_KEYS and _iso_day(v)}
        self._loaded_from_disk = True

    def _persist(self, cutoff_day: date) -> None:
        finalized = {
            day_str: dict(entry)
            for day_str, entry in sorted(self._days.items())
            if day_str <= self._scanned_until and day_str >= cutoff_day.isoformat()
        }
        payload = {
            'version': CACHE_VERSION,
            'built_until': self._built_until,
            'scanned_until': self._scanned_until,
            'last_full_scan': self._last_full_scan,
            'pending': self._pending,
            'days': finalized,
        }
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        tmp: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(
                mode='w',
                encoding='utf-8',
                dir=self.cache_path.parent,
                prefix=self.cache_path.name + '.',
                suffix='.tmp',
                delete=False,
            ) as fh:
                tmp = Path(fh.name)
                json.dump(payload, fh, ensure_ascii=False, separators=(',', ':'))
            for attempt in range(5):
                try:
                    os.replace(tmp, self.cache_path)
                    break
                except PermissionError:
                    if attempt == 4:
                        raise
                    time.sleep(0.02 * (attempt + 1))
        finally:
            if tmp and tmp.exists():
                try:
                    tmp.unlink()
                except OSError:
                    pass

    def needs_backfill(self, today: date | None = None) -> bool:
        cur = today or datetime.now().astimezone().date()
        yesterday = (cur - timedelta(days=1)).isoformat()
        with self._lock:
            return self._write_pending or bool(self._pending) or self._built_until != yesterday

    def due(self, *, force=False, today=None):
        if not self.needs_backfill(today):
            return False
        with self._lock:
            return force or time.monotonic() >= self._retry_at

    def _delay_retry(self):
        self._failures = min(self._failures + 1, 5)
        delay = min(RETRY_MIN_SECONDS * (2 ** (self._failures - 1)), RETRY_MAX_SECONDS)
        self._retry_at = time.monotonic() + delay

    def read(self, today: date | None = None) -> dict[str, Any]:
        cur = today or datetime.now().astimezone().date()
        yesterday = (cur - timedelta(days=1)).isoformat()
        start = cur - timedelta(days=HEATMAP_DAYS - 1)
        with self._lock:
            # Late archives and revised SQLite rows can alter already-finalized days.
            # Recheck history weekly, independently of the fast seven-day reader.
            recent_full = (self._last_full_scan and
                           0 <= (cur - date.fromisoformat(self._last_full_scan)).days < FULL_RECHECK_DAYS)
            if recent_full and self._scanned_until and self._scanned_until < cur.isoformat():
                delta_start = max(start, date.fromisoformat(self._scanned_until)) - timedelta(days=1)
                earliest = min([delta_start] + [date.fromisoformat(v) for v in self._pending.values()])
                start = max(start, earliest)
            reader = self._retry_reader or self._reader_factory()
        try:
            stats = reader.read(days=(cur - start).days + 1)
        except Exception:
            with self._lock:
                self._delay_retry()
            raise
        failed, errors = source_failures(stats)
        cutoff = cur - timedelta(days=HEATMAP_DAYS + 14)
        with self._lock:
            # Missing optional apps on a new install should not schedule retries.
            # A lost source with prior history, however, must be retried.
            affected = errors.copy()
            for d in stats.days:
                if d.day < cutoff or d.day > cur:
                    continue
                key = d.day.isoformat()
                prev = self._days.get(key)
                fresh = _day_to_dict(d)
                if prev:
                    affected.update(k for k in failed if prev.get(k, 0) > fresh[k])
                self._days[key] = _merge_day(prev, fresh, failed)
            affected.update(k for k in self._pending if k in failed)
            self._pending = {
                k: min(self._pending.get(k, start.isoformat()), start.isoformat())
                for k in sorted(affected)
            }
            if start == cur - timedelta(days=HEATMAP_DAYS - 1):
                self._last_full_scan = cur.isoformat()
            self._scanned_until = yesterday
            if self._pending:
                self._delay_retry()
                self._retry_reader = reader
            else:
                self._built_until = yesterday
                self._failures = 0
                self._retry_at = 0.0
                self._retry_reader = None
            for old_key in [k for k in self._days if k < cutoff.isoformat()]:
                del self._days[old_key]
            if not self._read_only:
                try:
                    self._persist(cutoff)
                    self._write_pending = False
                except OSError:
                    self._write_pending = True
                    self._delay_retry()
                    raise
        return self.snapshot(today=cur)

    def snapshot(
        self,
        recent_days: list[dict[str, Any]] | None = None,
        today: date | None = None,
        failed_sources: set[str] | None = None,
    ) -> dict[str, Any]:
        cur = today or datetime.now().astimezone().date()
        cur_monday = cur - timedelta(days=cur.weekday())
        start_day = cur_monday - timedelta(weeks=HEATMAP_WEEKS - 1)
        with self._lock:
            merged = dict(self._days)
            pending = sorted(self._pending)
            completed = self._built_until
            failed = set(pending) if failed_sources is None else failed_sources
            ready = bool(self._built_until or self._days or self._loaded_from_disk)

        if isinstance(recent_days, list):
            for item in recent_days:
                if not isinstance(item, dict):
                    continue
                day_str = str(item.get('day') or '')
                if not day_str:
                    continue
                merged[day_str] = _merge_day(merged.get(day_str), _normalize_day_entry(item, day_str), failed)

        days_out: list[dict[str, Any]] = []
        totals_map: dict[date, int] = {}
        active_days = 0
        total_sum = 0
        cursor = start_day
        while cursor <= cur:
            key = cursor.isoformat()
            entry = merged.get(key)
            if entry is None:
                entry = _normalize_day_entry({}, key)
            days_out.append(entry)
            tot = int(entry['total'])
            totals_map[cursor] = tot
            if tot > 0:
                active_days += 1
                total_sum += tot
            cursor += timedelta(days=1)

        return {
            'ready': ready,
            'pending': pending,
            'built_until': completed,
            'start': start_day.isoformat(),
            'end': cur.isoformat(),
            'weeks': HEATMAP_WEEKS,
            'active_days': active_days,
            'streak': compute_streak(totals_map, cur),
            'total': total_sum,
            'days': days_out,
        }
