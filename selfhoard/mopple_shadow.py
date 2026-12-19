"""Compare or rank agent retrieval reads against the family's central memory.

``knowledge.backend`` is ``local`` (default: nothing here runs), ``shadow`` (the local answer is returned unchanged
and the same question is asked to the central memory in a background worker, only to compare) or ``mopple``
(use matching IDs to retrieve current approved rows; raw evidence stays local).

Only reads that already passed every local check (credential, pause switch, scope, consent) are observed, and the
central memory is asked only when the read serves the archive's full view to its caller (the owner, or a grant the
archive already lets read everything that read returns). Anything else is counted as ``skipped_audience`` and nothing
leaves this app. The comparison log holds opaque ids, counts, a short query digest, the query length and timings:
never query text, source text, titles or error messages."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import queue
import threading
import time
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import quote, unquote

from .store import DomainError

log = logging.getLogger('selfhoard.mopple_shadow')

SETTING = 'knowledge.backend'
BACKENDS = ('local', 'shadow', 'mopple')
APP = 'dorian'
SCOPE = {'sphere': 'personal', 'project': 'dorian-archive'}   # where the central memory keeps this archive
SPACE = 'personal'                                             # the only space copied to the central memory
APP_PREFIX = 'hoard://dorian/'
# read -> (item kind in the central memory, URI prefix of one local id); the importer quotes ids with safe=''.
READS = {
    'read_context': ('claim', APP_PREFIX + 'claim/'),
    'read_reflection': ('memory', APP_PREFIX + 'card/'),
    'read_evidence': ('source', APP_PREFIX + 'source/'),
}
FULL_AUDIENCES = ('owner', 'full')
PAGE = 50                     # the local page size of read_context and read_reflection
LOG_NAME = 'mopple-shadow.jsonl'
QUEUE_SIZE = 16
TIMEOUT_S = 5.0
MAX_LINES = 2000


def query_fingerprint(query: Any) -> tuple[str, int]:
    """(first 12 hex chars of the SHA-256 of the stripped, lower-cased query, its length in characters)."""
    text = str(query)
    return hashlib.sha256(text.strip().lower().encode('utf-8')).hexdigest()[:12], len(text)


def item_uri(read: str, item_id: str) -> str:
    return READS[read][1] + quote(str(item_id), safe='')


def id_of(read: str, uri: Any) -> Optional[str]:
    prefix = READS[read][1]
    if isinstance(uri, str) and uri.startswith(prefix) and len(uri) > len(prefix):
        return unquote(uri[len(prefix):])
    return None


def effective(backend: str) -> str:
    return backend if backend in BACKENDS else 'local'


def validate_backend(value: Any) -> str:
    if not isinstance(value, str) or value not in BACKENDS:
        raise DomainError('invalid_setting', 422)
    return value


def audience_of(space: str, read: str, result: Any) -> Optional[str]:
    """``full`` when this agent read serves the archive's whole view for that read to its caller, else ``None``.

    The three observed tools return what they return to any grant that holds their scope: no per-audience filter
    applies to them (card audiences only narrow the owner-side reflection preview). Only the personal space is
    copied to the central memory, and a reflection read counts only when the portrait consent was on."""
    if space != SPACE or read not in READS:
        return None
    if read == 'read_reflection' and (not isinstance(result, dict) or result.get('revision') == 'disabled'):
        return None
    return 'full'


def _default_client(data_dir: Path) -> Callable[[str, str, int, float], dict]:
    def call(read: str, query: str, limit: int, timeout_s: float) -> dict:
        from .hoard_link import family, fam_know
        if not family.status().get('app'):        # this app's own family token (data/mcp-token) says who asks
            family.configure(APP, str(data_dir))
        if read == 'read_evidence':
            return fam_know._read('where', {'thing': item_uri(read, query), 'scope': SCOPE}, timeout_s)
        return fam_know._read('recall', {'query': query, 'scope': SCOPE, 'kinds': [READS[read][0]],
                                         'limit': limit, 'source_app': APP, 'reviewed_refs': True}, timeout_s)
    return call


def _hits(envelope: Any) -> list[dict]:
    data = envelope.get('result') if isinstance(envelope, dict) else None
    hits = data.get('hits') if isinstance(data, dict) else data
    return [h for h in hits if isinstance(h, dict)] if isinstance(hits, list) else []


def _code(value: Any) -> str:
    """An error code only: never a message, which could echo the arguments."""
    text = str(value or 'error')
    return text[:60] if text.replace('_', '').replace('-', '').isalnum() else 'error'


class Shadow:
    def __init__(self, data_dir: Path, client: Optional[Callable[[str, str, int, float], dict]] = None, *,
                 queue_size: int = QUEUE_SIZE, timeout_s: float = TIMEOUT_S, max_lines: int = MAX_LINES,
                 clock: Callable[[], float] = time.time):
        self.path = Path(data_dir) / LOG_NAME
        self._client = client or _default_client(Path(data_dir))
        self._timeout_s, self._max_lines, self._clock = timeout_s, max_lines, clock
        self._queue: 'queue.Queue[Optional[dict]]' = queue.Queue(maxsize=queue_size)
        self._lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        self._lines: Optional[int] = None
        self._stats = {'comparisons': 0, 'overlap_sum': 0.0, 'errors': 0, 'dropped': 0, 'last_error': '',
                       'reachable': None, 'recall_sum': 0.0, 'recall_n': 0, 'skipped_audience': 0,
                       'not_compared': 0, 'reads': 0, 'fallbacks': 0}

    def count(self, key: str) -> None:
        with self._lock:
            self._stats[key] += 1

    # ------------------------------------------------------------------ request side (never blocks, never raises)
    def submit(self, read: str, query: str, local_ids: list[str], local_ms: float, k: int,
               audience: Optional[str]) -> bool:
        """Queue one comparison. Nothing is queued, and nothing leaves this app, unless the audience is full."""
        try:
            if audience not in FULL_AUDIENCES or read not in READS:
                self.count('skipped_audience')
                return False
            job = {'read': read, 'query': str(query), 'local': [str(i) for i in local_ids],
                   'local_ms': round(float(local_ms), 1), 'k': max(1, int(k)), 'ts': self._clock()}
            self._queue.put_nowait(job)
        except queue.Full:
            self.count('dropped')
            return False
        except Exception:  # noqa: BLE001 - the request path must never fail because of the comparison
            return False
        self._ensure_worker()
        return True

    def _ensure_worker(self) -> None:
        with self._lock:
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._run, name='dorian-mopple-shadow', daemon=True)
                self._thread.start()

    def close(self, timeout: float = 2.0) -> None:
        thread = self._thread
        if thread is None or not thread.is_alive():
            return
        try:
            self._queue.put_nowait(None)
        except queue.Full:
            return
        thread.join(timeout)

    def drain(self, timeout: float = 5.0) -> bool:
        """Wait until the queued comparisons are done (tests)."""
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if self._queue.unfinished_tasks == 0:
                return True
            time.sleep(0.01)
        return False

    # ------------------------------------------------------------------ worker
    def _run(self) -> None:
        while True:
            job = self._queue.get()
            try:
                if job is None:
                    return
                self._compare(job)
            except Exception as exc:  # noqa: BLE001 - the worker must survive anything
                self._fail(type(exc).__name__)
            finally:
                self._queue.task_done()

    def _ask(self, job: dict) -> tuple[list[str], list[str], str]:
        read, k = job['read'], job['k']
        try:
            envelope = self._client(read, job['query'], k, self._timeout_s)
        except Exception as exc:  # noqa: BLE001
            return [], [], type(exc).__name__[:60]
        if not isinstance(envelope, dict):
            return [], [], 'bad_envelope'
        if read == 'read_evidence':
            result = envelope.get('result')
            if envelope.get('ok'):
                found = isinstance(result, dict) and id_of(read, result.get('uri')) == job['query']
                return ([job['query']] if found else []), [], ''
            if isinstance(result, dict) and result.get('kind') == 'not_found':
                return [], [], ''
            return [], [], _code(envelope.get('kind'))
        if not envelope.get('ok'):
            return [], [], _code(envelope.get('kind'))
        found: list[str] = []
        unmapped: list[str] = []
        for hit in _hits(envelope):
            uri = hit.get('uri')
            if not isinstance(uri, str) or not uri.startswith(APP_PREFIX):
                continue                                          # another app's item
            item_id = id_of(read, uri)
            if item_id is None:
                unmapped.append(uri[:200])
            elif item_id not in found:
                found.append(item_id)
        return found[:k], unmapped, ''

    def _compare(self, job: dict) -> None:
        local, k = job['local'], job['k']
        started = time.perf_counter()
        mopple, unmapped, error = self._ask(job)
        mopple_ms = round((time.perf_counter() - started) * 1000, 1)
        overlap = None
        if not error:
            union = max(len(local), len(mopple))
            overlap = 1.0 if union == 0 else round(len(set(local) & set(mopple)) / union, 4)
        query_sha, query_len = query_fingerprint(job['query'])
        row = {'ts': round(job['ts'], 3), 'read': job['read'], 'query_sha': query_sha, 'query_len': query_len,
               'local_ids': local, 'mopple_ids': mopple, 'overlap_at_k': overlap, 'k': k,
               'missing_in_mopple': [i for i in local if i not in mopple] if not error else [],
               'missing_in_local': [i for i in mopple if i not in local], 'unmapped_mopple_uris': unmapped,
               'local_ms': job['local_ms'], 'mopple_ms': mopple_ms, 'error': error}
        self._append(row)
        with self._lock:
            self._stats['comparisons'] += 1
            self._stats['reachable'] = not error
            if error:
                self._stats['errors'] += 1
                self._stats['last_error'] = error
            else:
                self._stats['overlap_sum'] += overlap or 0.0
                if local:
                    self._stats['recall_sum'] += len(set(local) & set(mopple)) / len(local)
                    self._stats['recall_n'] += 1

    def _fail(self, code: str) -> None:
        with self._lock:
            self._stats['errors'] += 1
            self._stats['last_error'] = code
        log.warning('shadow comparison failed: %s', code)

    def _append(self, row: dict) -> None:
        line = json.dumps(row, ensure_ascii=False, allow_nan=False) + '\n'
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.path, 'a', encoding='utf-8', newline='\n') as handle:
                handle.write(line)
            self._lines = (self._lines if self._lines is not None else self._count()) + 1
            if self._lines > self._max_lines + 200:
                self._trim()
        except OSError as exc:
            self._fail('log_' + type(exc).__name__)

    def _count(self) -> int:
        with open(self.path, 'rb') as handle:
            return sum(1 for _ in handle)

    def _trim(self) -> None:
        with open(self.path, 'r', encoding='utf-8', newline='\n') as handle:
            keep = handle.readlines()[-self._max_lines:]
        tmp = self.path.with_suffix('.tmp')
        with open(tmp, 'w', encoding='utf-8', newline='\n') as handle:
            handle.writelines(keep)
        os.replace(tmp, self.path)
        self._lines = len(keep)

    # ------------------------------------------------------------------ status
    def summary(self, backend: str) -> dict[str, Any]:
        with self._lock:
            s = dict(self._stats)
        done = s['comparisons'] - s['errors']
        out = {'backend': backend, 'effective': effective(backend), 'comparisons': s['comparisons'],
               'mean_overlap': round(s['overlap_sum'] / done, 4) if done > 0 else None,
               'mean_local_recall': round(s['recall_sum'] / s['recall_n'], 4) if s['recall_n'] else None,
               'errors': s['errors'], 'last_error': s['last_error'], 'mopple_reachable': s['reachable'],
               'dropped': s['dropped'], 'skipped_audience': s['skipped_audience'],
               'not_compared': s['not_compared']}
        if backend == 'mopple':
            out.update(reads=s['reads'], fallbacks=s['fallbacks'])
        return out


class Knowledge:
    """The ``knowledge.backend`` switch and the observer of agent reads."""

    def __init__(self, data_dir: Path, backend: str = 'local', client=None):
        self.backend = backend if backend in BACKENDS else 'local'
        self.shadow = Shadow(data_dir, client)

    def retrieve(self, space, read, query, eligible, matches):
        """Only live, shareable rows provide content. A central hit never grants access."""
        if (self.backend != 'mopple' or space != SPACE or not query.strip() or not eligible
                or read not in ('read_context', 'read_reflection')):
            return matches
        try:
            response = self.shadow._client(read, query, PAGE, self.shadow._timeout_s)
            data = response.get('result')
            reachable = response.get('ok') and not response.get('cached') and (
                isinstance(data, list) or isinstance(data, dict) and data.get('ok') is not False
                and isinstance(data.get('hits'), list))
            by_id = {row['id']: row for row in eligible}
            ordered = {}
            for hit in _hits(response) if reachable else ():
                scope = hit.get('scope')
                if not isinstance(scope, dict) or any(scope.get(k) != v for k, v in SCOPE.items()) or scope.get('world'):
                    continue
                key = id_of(read, hit.get('uri'))
                if key in by_id:
                    ordered[key] = by_id[key]
        except Exception:
            reachable, ordered = False, {}
        with self.shadow._lock:
            self.shadow._stats['reachable'] = bool(reachable)
            self.shadow._stats['reads' if ordered else 'fallbacks'] += 1
        if not ordered:
            return matches
        for row in matches:
            ordered.setdefault(row['id'], row)
        return list(ordered.values())

    def observe(self, space: str, read: str, data: Any, result: Any, local_ms: float) -> None:
        """Called after a read passed every local check and its answer is final. Never raises, never waits."""
        try:
            if read not in READS or not (self.backend == 'shadow' or
                                         self.backend == 'mopple' and read == 'read_evidence'):
                return
            audience = audience_of(space, read, result)
            if audience is None:
                self.shadow.count('skipped_audience')
                return
            if read == 'read_evidence':
                source = result.get('source') if isinstance(result, dict) else None
                local = [source['id']] if isinstance(source, dict) and source.get('id') else []
                self.shadow.submit(read, data.id, local, local_ms, 1, audience)
                return
            query = data.query.strip()
            if not query or data.offset:                 # listings and later pages are not retrieval: not compared
                self.shadow.count('not_compared')
                return
            rows = result.get('own_statements' if read == 'read_context' else 'memories') or []
            local = [row['id'] for row in rows if isinstance(row, dict) and row.get('id')]
            self.shadow.submit(read, data.query, local, local_ms, PAGE, audience)
        except Exception:  # noqa: BLE001
            return

    def summary(self) -> dict[str, Any]:
        return self.shadow.summary(self.backend)
