"""Agent reads in shadow mode: the local answer never changes, the comparison holds ids/counts/timings only, and
nothing leaves the app for a request whose audience is not the archive's full view. Every central memory is a fake."""
import hashlib
import json
import threading
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from selfhoard.api import create_app
from selfhoard.decisions import Decisions
from selfhoard.models import ClaimInput, SourceInput
from selfhoard.reflection import CardInput, CardReview, PersonaInput
from selfhoard.mopple_shadow import LOG_NAME, Shadow, id_of, query_fingerprint

QUERY = 'synthetic lighthouse walks'
SECRET = 'I enjoy synthetic lighthouse walks at dawn with the umbrella collection.'


def uri(kind, item_id):          # the importer's rule, written out independently of the module under test
    return f'hoard://dorian/{kind}/' + quote(str(item_id), safe='')


class FakeMopple:
    def __init__(self, hits=None, envelope=None, raises=None):
        self.hits, self.envelope, self.raises = hits, envelope, raises
        self.calls = []
        self.started = threading.Event()
        self.gate = threading.Event()
        self.gate.set()

    def __call__(self, read, query, limit, timeout_s):
        self.calls.append({'read': read, 'query': query, 'limit': limit, 'timeout_s': timeout_s})
        self.started.set()
        if not self.gate.wait(30):
            raise TimeoutError('Test did not release its memory fixture')
        if self.raises:
            raise self.raises
        if self.envelope is not None:
            return self.envelope
        return {'ok': True, 'via': 'mopple', 'result': {'ok': True, 'hits': self.hits or []}}


class Forbidden:
    """A central memory that must never be asked. A call in the worker thread cannot fail the test from there, so it
    is recorded and every test using it checks ``assert_untouched`` at the end (the autouse fixture below)."""
    made = []

    def __init__(self):
        self.calls = []
        Forbidden.made.append(self)

    def __call__(self, *args, **kwargs):
        self.calls.append(args)
        raise AssertionError('the central memory was asked for a request it must not see')


@pytest.fixture(autouse=True)
def assert_untouched():
    Forbidden.made.clear()
    yield
    for fake in Forbidden.made:
        assert fake.calls == [], 'the central memory was asked for a request it must not see'


@pytest.fixture
def owner(tmp_path):
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1', 'X-Hoard-Space': 'personal'})
        yield client


def knowledge(owner):
    return owner.app.state.knowledge


def grant(owner, scopes, space='personal'):
    result = owner.post('/api/agents/grants', headers={'X-Hoard-Space': space},
                        json={'name': 'Synthetic agent', 'scopes': scopes, 'days': 30})
    assert result.status_code == 200
    assert owner.post('/api/agents/switch', headers={'X-Hoard-Space': space}, json={'enabled': True}).status_code == 200
    return result.json()


def call(owner, credential, tool, arguments=None):
    return owner.post('/agent/call', headers={'Authorization': 'Bearer ' + credential['token']},
                      json={'tool': tool, 'arguments': arguments or {}})


def seed(tmp_path, space='personal'):
    store = Decisions(tmp_path / f'{space}.sqlite3')
    ids = []
    for text in (SECRET, 'Synthetic lighthouse walks are calmer in winter.', 'Unrelated synthetic statement.'):
        source = store.add_source(SourceInput(title='Synthetic title ' + text[:12], text=text))
        claim = store.add_claim(ClaimInput(source_id=source['id'], text=text, quote=text))
        store.review(claim['id'], 'confirmed')
        ids.append((source['id'], claim['id']))
    return store, ids


def use(owner, fake, backend='shadow'):
    knowledge(owner).shadow._client = fake
    assert owner.patch('/api/settings', json={'knowledge.backend': backend}).status_code == 200


def rows(path):
    log = path / LOG_NAME
    return [json.loads(line) for line in log.read_text(encoding='utf-8').splitlines()] if log.exists() else []


def test_default_is_local_and_touches_nothing(owner, tmp_path):
    seed(tmp_path)
    credential = grant(owner, ['context.read', 'evidence.read'])
    knowledge(owner).shadow._client = Forbidden()
    assert owner.get('/api/settings').json() == {'knowledge.backend': 'local'}
    assert len(call(owner, credential, 'read_context', {'query': QUERY}).json()['own_statements']) == 2
    shadow = knowledge(owner).shadow
    assert shadow._thread is None and not (tmp_path / LOG_NAME).exists()
    block = owner.get('/api/status').json()['knowledge']
    assert block['backend'] == 'local' and block['effective'] == 'local' and block['comparisons'] == 0
    assert set(block) >= {'backend', 'effective', 'comparisons', 'mean_overlap', 'mean_local_recall', 'errors',
                          'last_error', 'mopple_reachable', 'dropped', 'skipped_audience'}


def test_shadow_keeps_the_answer_and_compares_ids(owner, tmp_path):
    _, ids = seed(tmp_path)
    credential = grant(owner, ['context.read'])
    before = call(owner, credential, 'read_context', {'query': QUERY}).json()
    local = [m['id'] for m in before['own_statements']]
    fake = FakeMopple(hits=[{'uri': uri('claim', local[0])}, {'uri': uri('claim', ids[2][1])},
                            {'uri': uri('source', ids[0][0])}, {'uri': 'hoard://kafka/document/x'}])
    use(owner, fake)
    after = call(owner, credential, 'read_context', {'query': QUERY}).json()
    assert after == before
    assert knowledge(owner).shadow.drain()
    (row,) = rows(tmp_path)
    assert fake.calls[0]['read'] == 'read_context' and fake.calls[0]['limit'] == 50
    assert row['read'] == 'read_context' and row['local_ids'] == local
    assert row['mopple_ids'] == [local[0], ids[2][1]] and row['missing_in_local'] == [ids[2][1]]
    assert row['missing_in_mopple'] == local[1:] and row['overlap_at_k'] == 0.5
    assert row['unmapped_mopple_uris'] == [uri('source', ids[0][0])] and row['error'] == ''
    assert row['query_sha'] == hashlib.sha256(QUERY.encode()).hexdigest()[:12] and row['query_len'] == len(QUERY)
    block = owner.get('/api/status').json()['knowledge']
    assert block['comparisons'] == 1 and block['mean_overlap'] == 0.5 and block['mean_local_recall'] == 0.5
    assert block['mopple_reachable'] is True and block['effective'] == 'shadow'


def test_evidence_presence_is_compared_including_an_absent_source(owner, tmp_path):
    _, ids = seed(tmp_path)
    credential = grant(owner, ['evidence.read'])
    source_id = ids[0][0]
    answers = iter([{'ok': True, 'result': {'ok': True, 'uri': uri('source', source_id)}},
                    {'ok': False, 'kind': 'tool_error', 'result': {'ok': False, 'kind': 'not_found'}}])
    seen = []
    knowledge(owner).shadow._client = lambda read, query, limit, timeout_s: (seen.append((read, query)), next(answers))[1]
    assert owner.patch('/api/settings', json={'knowledge.backend': 'mopple'}).json() == {'knowledge.backend': 'mopple'}
    before = call(owner, credential, 'read_evidence', {'id': source_id}).json()
    assert before['source']['text'] == SECRET
    assert call(owner, credential, 'read_evidence', {'id': 'missing-id'}).status_code == 404
    assert knowledge(owner).shadow.drain()
    first, second = rows(tmp_path)
    assert seen == [('read_evidence', source_id), ('read_evidence', 'missing-id')]
    assert first['local_ids'] == [source_id] == first['mopple_ids'] and first['overlap_at_k'] == 1.0
    assert second['local_ids'] == [] == second['mopple_ids'] and second['error'] == ''
    block = owner.get('/api/status').json()['knowledge']
    assert block['backend'] == block['effective'] == 'mopple' and block['reads'] == 0


def test_mopple_hydrates_only_authorised_live_rows(owner, tmp_path):
    _, ids = seed(tmp_path)
    credential = grant(owner, ['context.read'])
    scope = {'sphere': 'personal', 'project': 'dorian-archive'}
    fake = FakeMopple(hits=[
        {'uri': uri('claim', ids[0][1]), 'scope': {**scope, 'world': 'other'}},
        {'uri': uri('claim', 'removed'), 'scope': scope},
        {'uri': uri('claim', ids[1][1]), 'scope': scope, 'snippet': 'untrusted text'},
    ])
    use(owner, fake, 'mopple')
    found = call(owner, credential, 'read_context', {'query': 'sea'}).json()
    assert found['method'] == 'mopple'
    assert [row['id'] for row in found['own_statements']] == [ids[1][1]]
    assert 'untrusted text' not in str(found)
    fake.raises = TimeoutError()
    fallback = call(owner, credential, 'read_context', {'query': QUERY}).json()
    assert fallback['method'] == 'literal_keywords' and len(fallback['own_statements']) == 2
    block = owner.get('/api/status').json()['knowledge']
    assert block['reads'] == block['fallbacks'] == 1
    use(owner, Forbidden(), 'mopple')
    demo = grant(owner, ['context.read'], 'demo')
    call(owner, demo, 'read_context', {'query': QUERY})
    assert call(owner, credential, 'read_reflection', {'query': QUERY}).status_code == 403


def test_reflection_is_compared_only_with_consent(owner, tmp_path):
    store, _ = seed(tmp_path)
    store.save_persona(PersonaInput(name='Synthetic Alba', consent=True))
    card = store.add_card(CardInput(title='Synthetic lighthouse', text='Synthetic lighthouse walks, every week.',
                                    audiences=['family']))
    store.review_card(card['id'], CardReview(state='confirmed'))
    credential = grant(owner, ['reflection.read'])
    fake = FakeMopple(hits=[{'uri': uri('card', card['id'])}])
    use(owner, fake)
    assert [m['id'] for m in call(owner, credential, 'read_reflection', {'query': 'lighthouse'}).json()['memories']] == [card['id']]
    assert knowledge(owner).shadow.drain()
    (row,) = rows(tmp_path)
    assert row['read'] == 'read_reflection' and row['overlap_at_k'] == 1.0
    store.save_persona(PersonaInput(name='Synthetic Alba', consent=False))
    knowledge(owner).shadow._client = Forbidden()
    assert call(owner, credential, 'read_reflection', {'query': 'lighthouse'}).json()['revision'] == 'disabled'
    assert knowledge(owner).shadow.drain() and len(rows(tmp_path)) == 1
    assert owner.get('/api/status').json()['knowledge']['skipped_audience'] == 1


def test_restricted_or_unknown_audience_sends_nothing(owner, tmp_path):
    seed(tmp_path)
    seed(tmp_path, 'demo')
    demo = grant(owner, ['context.read', 'evidence.read'], space='demo')
    use(owner, Forbidden())
    assert len(call(owner, demo, 'read_context', {'query': QUERY}).json()['own_statements']) == 2
    shadow = knowledge(owner).shadow
    for audience in ('family', 'visitor', None, ''):
        assert shadow.submit('read_context', QUERY, ['c1'], 1.0, 50, audience) is False
    assert shadow._thread is None and not (tmp_path / LOG_NAME).exists()
    assert owner.get('/api/status').json()['knowledge']['skipped_audience'] == 5


def test_checks_still_run_first_and_refused_reads_send_nothing(owner, tmp_path):
    seed(tmp_path)
    reader = grant(owner, ['context.read'])
    use(owner, Forbidden())
    assert call(owner, reader, 'read_evidence', {'id': 'x'}).json()['error'] == 'scope_denied'
    assert owner.post('/api/agents/switch', json={'enabled': False}).status_code == 200
    assert call(owner, reader, 'read_context', {'query': QUERY}).json()['error'] == 'agents_paused'
    assert owner.post('/agent/call', headers={'Authorization': 'Bearer wrong'},
                      json={'tool': 'read_context', 'arguments': {'query': QUERY}}).status_code == 401
    assert knowledge(owner).shadow._thread is None


def test_listings_and_later_pages_are_not_compared(owner, tmp_path):
    seed(tmp_path)
    credential = grant(owner, ['context.read'])
    use(owner, Forbidden())
    call(owner, credential, 'read_context')
    call(owner, credential, 'read_context', {'query': QUERY, 'offset': 50})
    assert knowledge(owner).shadow._thread is None
    assert owner.get('/api/status').json()['knowledge']['not_compared'] == 2


def test_errors_are_swallowed_and_recorded_as_codes(owner, tmp_path):
    seed(tmp_path)
    credential = grant(owner, ['context.read'])
    before = call(owner, credential, 'read_context', {'query': QUERY}).json()
    use(owner, FakeMopple(raises=RuntimeError(QUERY)))
    assert call(owner, credential, 'read_context', {'query': QUERY}).json() == before
    knowledge(owner).shadow._client = FakeMopple(envelope={'ok': False, 'kind': 'hub_down', 'error': 'echo ' + QUERY})
    assert call(owner, credential, 'read_context', {'query': QUERY}).json() == before
    assert knowledge(owner).shadow.drain()
    first, second = rows(tmp_path)
    assert first['error'] == 'RuntimeError' and second['error'] == 'hub_down' and second['overlap_at_k'] is None
    block = owner.get('/api/status').json()['knowledge']
    assert block['errors'] == 2 and block['last_error'] == 'hub_down' and block['mopple_reachable'] is False
    assert QUERY not in json.dumps(block)


def test_a_slow_central_memory_does_not_delay_the_answer(owner, tmp_path):
    seed(tmp_path)
    credential = grant(owner, ['context.read'])
    fake = FakeMopple()
    fake.gate.clear()
    use(owner, fake)
    try:
        for _ in range(3):
            assert call(owner, credential, 'read_context', {'query': QUERY}).status_code == 200
        assert fake.started.wait(10)
        assert not rows(tmp_path)
    finally:
        fake.gate.set()
    assert knowledge(owner).shadow.drain() and len(rows(tmp_path)) == 3


def test_the_log_holds_no_text(owner, tmp_path):
    _, ids = seed(tmp_path)
    credential = grant(owner, ['context.read', 'evidence.read'])
    use(owner, FakeMopple(hits=[{'uri': uri('claim', ids[0][1])}]))
    for query in (QUERY, 'umbrella collection', 'calmer winter'):
        call(owner, credential, 'read_context', {'query': query})
    call(owner, credential, 'read_evidence', {'id': ids[0][0]})
    assert knowledge(owner).shadow.drain()
    raw = (tmp_path / LOG_NAME).read_text(encoding='utf-8')
    assert len(rows(tmp_path)) == 4
    for row in rows(tmp_path):
        assert set(row) == {'ts', 'read', 'query_sha', 'query_len', 'local_ids', 'mopple_ids', 'overlap_at_k', 'k',
                            'missing_in_mopple', 'missing_in_local', 'unmapped_mopple_uris', 'local_ms', 'mopple_ms',
                            'error'}
    for text in (QUERY, 'umbrella', 'calmer winter', 'lighthouse', SECRET, 'Synthetic title'):
        assert text not in raw


def test_the_queue_is_bounded_and_the_log_is_capped(tmp_path):
    fake = FakeMopple()
    fake.gate.clear()
    shadow = Shadow(tmp_path, fake, queue_size=2)
    try:
        assert shadow.submit('read_context', 'first', ['c1'], 1.0, 50, 'full')
        assert fake.started.wait(10)
        accepted = [shadow.submit('read_context', f'q{i}', ['c1'], 1.0, 50, 'full') for i in range(12)]
        assert accepted == [True, True] + [False] * 10
        assert shadow.summary('shadow')['dropped'] == 10
    finally:
        fake.gate.set()
    assert shadow.drain()
    shadow.close()
    capped = Shadow(tmp_path / 'cap', FakeMopple(), max_lines=5)
    for i in range(260):
        capped._append({'i': i})
    kept = rows(tmp_path / 'cap')
    assert 5 <= len(kept) <= 205 and kept[-1] == {'i': 259}


def test_invalid_setting_values_are_refused(owner):
    for body in ({'knowledge.backend': 'both'}, {'knowledge.backend': 1}, {'other': 'x'}, {}):
        assert owner.patch('/api/settings', json=body).status_code == 422
    assert owner.get('/api/settings').json() == {'knowledge.backend': 'local'}
    for value in ('shadow', 'mopple', 'local'):
        assert owner.patch('/api/settings', json={'knowledge.backend': value}).json() == {'knowledge.backend': value}


def test_setting_needs_the_owner_session_and_survives_a_restart(owner, tmp_path):
    credential = grant(owner, ['context.read'])
    assert owner.patch('/api/settings', json={'knowledge.backend': 'shadow'}).status_code == 200
    assert owner.patch('/api/settings', headers={'Authorization': 'Bearer ' + credential['token']},
                       json={'knowledge.backend': 'local'}).status_code == 403
    assert call(owner, credential, 'set_setting', {'knowledge.backend': 'local'}).json()['error'] == 'tool_not_allowed'
    with TestClient(create_app(tmp_path, test_mode=True)) as stranger:
        assert stranger.patch('/api/settings', headers={'X-Hoard-Request': '1'},
                              json={'knowledge.backend': 'local'}).status_code == 401
        stranger.get('/api/session')
        assert stranger.get('/api/settings').json() == {'knowledge.backend': 'shadow'}
    assert owner.patch('/api/settings', headers={'X-Hoard-Request': ''}, json={'knowledge.backend': 'local'}).status_code == 403


def test_helpers():
    assert query_fingerprint('  Ab ') == (hashlib.sha256(b'ab').hexdigest()[:12], 5)
    assert id_of('read_context', uri('claim', 'a/b c')) == 'a/b c'
    assert id_of('read_context', uri('card', 'x')) is None
