import json
from hashlib import sha256
import asyncio
import httpx
import pytest
from pydantic import ValidationError
from fastapi.testclient import TestClient
from selfhoard.api import create_app
from selfhoard.card_comparisons import (
    AttachRequest, ComparisonInputQuery, OwnerStyleInput, ProcedureInput, Ref, StyleInput, attach, attach_style_result, read_attached_style_pair,
    comparison_projects, family, list_comparison_deliveries, material, read_comparison_input, read_owner_style_review,
    read_procedure_evaluation, read_style_contrast, read_style_judgment, resume, save_owner_style_review, send_procedures, send_style,
)
from selfhoard.reflection import Reflection, PersonaInput, CardInput, CardReview, ChatPreviewInput, ReflectionAnswer, ExpressionPattern
from selfhoard.providers import ProviderManager, ProviderInput
from selfhoard.procedure_archive import archive_procedure_evaluation, archive_procedure_progress
from selfhoard.procedure_results import read_evaluation_file_preview, read_procedure_progress, set_evaluation_name
from selfhoard.style_review_archive import archive_external_style_judgment, archive_owner_style_review
from selfhoard.decisions import Decisions, DecisionVault, EpisodeInput, PredictInput, BlindAnswer
from selfhoard.store import DomainError


@pytest.fixture
def memory(tmp_path):
    value=Reflection(tmp_path/'memory.db')
    value.save_persona(PersonaInput(name='Synthetic Alba',consent=True))
    return value


@pytest.fixture
def provider(tmp_path):
    manager=ProviderManager(tmp_path/'providers.db')
    return manager, manager.save(ProviderInput(name='Test local',model='test'))


def card(memory, **kwargs):
    item=memory.add_card(CardInput(title='Synthetic words',text='Bueno, vamos por partes.',**kwargs))
    memory.review_card(item['id'],CardReview(state='confirmed'))
    return item


def preview(memory,provider,**kwargs):
    provider={k:v for k,v in provider.items() if k!='has_key'}
    return memory.preview(ChatPreviewInput(question='¿Qué diría?',provider_id=provider['id'],**kwargs),provider)


def complete(memory,p):
    packet=memory.prepared(p['id'],p['digest'])
    memory.begin_send(p['id'])
    return memory.complete(packet,ReflectionAnswer(text='Vamos por partes.',kind='reflection',citations=[p['payload']['evidence'][0]['id']]),{})


def test_conversation_reopens_saved_model_usage(memory, provider):
    card(memory)
    p = preview(memory, provider[1])
    packet = memory.prepared(p['id'], p['digest'])
    memory.begin_send(p['id'])
    usage = {'provider': 'Test local', 'model': 'test', 'input_tokens': 42,
             'output_tokens': None, 'estimated_max_cost': 0.0123}
    memory.complete(packet, ReflectionAnswer(text='Vamos por partes.', kind='reflection',
                                             citations=[p['payload']['evidence'][0]['id']]), usage)
    turns = memory.conversations()[0]['turns']
    assert turns[0]['usage'] == usage


def test_filing_a_turn_preserves_generated_attribution_and_the_exact_address(memory, provider):
    card(memory)
    p = preview(memory, provider[1])
    packet = memory.prepared(p['id'], p['digest'])
    memory.begin_send(p['id'])
    answer = ReflectionAnswer(
        text='An invented reply.', kind='reflection', uncertainty='Some context is missing.',
    )
    turn = memory.complete(packet, answer, {})
    source = memory.file_turn(turn['id'])
    assert source['title'] == p['payload']['question']
    assert source['kind'] == 'assistant' and source['author'] == 'Dorian'
    assert source['text'] == ('An invented reply.\n\nSome context is missing.\n\n'
                              'hoard://dorian/turn/' + turn['id'])
    assert memory.file_turn(turn['id'])['id'] == source['id']
    assert memory.search('invented')['matches'] == []


def test_comparison_material_finds_replies_citing_the_same_source(memory, provider):
    first = card(memory)
    second = card(memory, source_id=first['source_id'])
    unrelated = memory.add_card(CardInput(title='Synthetic map', text='An invented route.'))
    memory.review_card(unrelated['id'], CardReview(state='confirmed'))
    direct = complete(memory, preview(memory, provider[1], preferred_card_id=first['id']))
    shared = complete(memory, preview(memory, provider[1], preferred_card_id=second['id']))
    complete(memory, preview(memory, provider[1], preferred_card_id=unrelated['id']))
    prepared = material(memory, first['id'])
    assert prepared['card']['uri'] == 'hoard://dorian/card/' + first['id']
    assert prepared['examples'][0]['excerpt'] == first['text']
    assert prepared['examples'][0]['source']['uri'] == 'hoard://dorian/source/' + first['source_id']
    assert prepared['examples'][0]['source']['revision']
    assert {reply['id']: reply['direct'] for reply in prepared['replies']} == {
        direct['id']: True, shared['id']: False,
    }


def test_received_comparison_links_only_the_chosen_card_and_recovers_its_receipt(tmp_path):
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        first = client.post('/api/reflection/cards', json={'title': 'First sample', 'text': 'A fictional sample.'}).json()
        second = client.post('/api/reflection/cards', json={
            'title': 'Other sample', 'text': first['text'], 'source_id': first['source_id'],
        }).json()
        for item in (first, second):
            client.post('/api/reflection/cards/' + item['id'] + '/review', json={'state': 'confirmed'})
        url = f"/api/reflection/cards/{first['id']}/comparison-material"
        card_ref = client.get(url).json()['card']
        file_ref = {'uri': 'hoard://atlas/file/synthetic-comparison', 'revision': 'fictional-r1', 'locator': 'page:2'}
        request = {
            'v': 1, 'request_id': 'synthetic-receipt', 'flow_id': 'synthetic-flow',
            'origin': file_ref, 'scope': {'sphere': 'personal'},
            'project': {'uri': 'hoard://atlas/project/example', 'revision': 'fictional-project'},
            'payload': {
                'card': card_ref, 'chosen': 'tie', 'reason': 'Both preserve the fictional wording.',
                'comparison': {'file': file_ref, 'sha256': 'a' * 64, 'size_bytes': 123, 'mime': 'application/json'},
            },
        }
        endpoint = '/api/reflection/style-comparisons'
        receipt = client.post(endpoint, json=request).json()
        assert receipt['status'] == 'done' and receipt['result'] == card_ref and receipt['outputs'] == [file_ref]
        assert client.post(endpoint, json=request).json() == receipt
        assert client.get('/api/reflection/family-deliveries/synthetic-receipt').json() == receipt
        request['payload']['chosen'] = 'right'
        assert client.post(endpoint, json=request).json()['code'] == 'request_mismatch'
        summary = client.get('/api/reflection/comparisons').json()['deliveries'][0]
        assert summary['ref']['uri'] == 'hoard://dorian/comparison/' + summary['id']
        assert client.get(url).json()['deliveries'] == [
            {'id': summary['id'], 'operation': 'attach_style_comparison', 'receipt': receipt},
        ]
        assert client.get(f"/api/reflection/cards/{second['id']}/comparison-material").json()['deliveries'] == []


def test_style_comparison_preserves_order_and_recovers_the_pending_receipt(memory, provider, monkeypatch):
    item = card(memory)
    first = complete(memory, preview(memory, provider[1]))
    second = complete(memory, preview(memory, provider[1]))
    calls = []
    artifact = {'uri': 'hoard://atlas/file/synthetic-judgment', 'revision': 'fictional-r2', 'locator': 'page:2'}

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        if tool == 'compare_style_pair':
            return {'ok': True, 'result': {'status': 'pending', 'request_id': args['request_id'], 'job_id': 'synthetic'}}
        return {'ok': True, 'result': {'status': 'done', 'request_id': args['request_id'], 'result': artifact,
                                       'outputs': [artifact], 'details': {'chosen': 'tie'}}}

    monkeypatch.setattr(family, 'call', call)
    data = StyleInput(
        project=Ref(uri='hoard://atlas/project/example', revision='project-r1'),
        left_id=second['id'], right_id=first['id'], prompt='Compare the invented examples.',
    )
    pending = send_style(memory, item['id'], data, 'personal')
    assert pending['status'] == 'pending'
    assert calls[0][:2] == ('hyde', 'compare_style_pair')
    envelope = calls[0][2]
    assert envelope['v'] == 1 and envelope['scope'] == {'sphere': 'personal', 'project': 'example'}
    assert envelope['origin']['uri'].endswith('/' + item['id'])
    assert envelope['payload']['variants']['left']['uri'] == 'hoard://dorian/turn/' + second['id']
    assert envelope['payload']['variants']['right']['uri'] == 'hoard://dorian/turn/' + first['id']
    assert envelope['payload']['examples'][0]['excerpt'] == item['text']
    receipt = resume(memory, item['id'], pending['request_id'])
    assert receipt['result'] == artifact
    assert send_style(memory, item['id'], data, 'personal') == receipt
    assert calls[1:] == [('hyde', 'family_delivery_get', {'request_id': pending['request_id']})]


def test_owner_style_review_stays_on_its_card_with_ordered_sources(memory, provider):
    item = card(memory)
    sibling = card(memory, source_id=item['source_id'])
    first = complete(memory, preview(memory, provider[1], preferred_card_id=item['id']))
    second = complete(memory, preview(memory, provider[1], preferred_card_id=sibling['id']))
    data = OwnerStyleInput(
        chosen='right', reason='The fictional second reply is closer.', left_id=first['id'], right_id=second['id'],
    )
    saved = save_owner_style_review(memory, item['id'], data)
    assert save_owner_style_review(memory, item['id'], data) == saved
    details = saved['details']
    assert details['chosen'] == 'right' and details['reason'] == data.reason and details['attribution'] == 'owner'
    assert [ref['uri'] for ref in details['variants'].values()] == [
        'hoard://dorian/turn/' + first['id'], 'hoard://dorian/turn/' + second['id'],
    ]
    assert details['examples'][0]['excerpt'] == item['text']
    review = read_owner_style_review(memory, item['id'], saved['request_id'])
    assert review['receipt'] == saved
    assert read_comparison_input(memory, ComparisonInputQuery(
        request_id=saved['request_id'], ref=details['variants']['right'],
    ))['ref'] == details['variants']['right']
    assert list_comparison_deliveries(memory)['deliveries'][0]['ref'] == review['ref']
    assert len(material(memory, item['id'])['deliveries']) == 1
    assert material(memory, sibling['id'])['deliveries'] == []


def test_style_contrast_aligns_reversed_choices_and_matches_only_the_same_pair(memory, provider, monkeypatch):
    item = card(memory)
    first, second, unrelated = [
        complete(memory, preview(memory, provider[1], preferred_card_id=item['id']))
        for _ in range(3)
    ]
    owner = save_owner_style_review(memory, item['id'], OwnerStyleInput(
        chosen='right', reason='Owner reason.', left_id=first['id'], right_id=second['id'], prompt='Owner prompt.',
    ))
    assert read_style_contrast(memory, item['id'], owner['request_id'])['matches'] == []

    def call(app, tool, args, **options):
        assert (app, tool) == ('hyde', 'compare_style_pair')
        return {'ok': True, 'result': {
            'status': 'done', 'request_id': args['request_id'],
            'result': {'uri': 'hoard://atlas/file/' + args['request_id'], 'revision': 'fictional-r1'},
            'details': {'chosen': 'left', 'reason': 'External reason.'},
        }}

    monkeypatch.setattr(family, 'call', call)
    project = Ref(uri='hoard://atlas/project/example', revision='project-r1')
    reversed_result = send_style(memory, item['id'], StyleInput(
        project=project, left_id=second['id'], right_id=first['id'], prompt='Reversed pair.',
    ), 'personal')
    normal_result = send_style(memory, item['id'], StyleInput(
        project=project, left_id=first['id'], right_id=second['id'], prompt='Original order.',
    ), 'personal')
    send_style(memory, item['id'], StyleInput(
        project=project, left_id=first['id'], right_id=unrelated['id'], prompt='Other pair.',
    ), 'personal')

    latest = read_style_contrast(memory, item['id'], owner['request_id'])
    contrast = read_style_contrast(memory, item['id'], owner['request_id'], reversed_result['request_id'])
    assert [match['request_id'] for match in contrast['matches']] == [
        normal_result['request_id'], reversed_result['request_id'],
    ]
    assert latest['external']['chosen'] == 'left' and latest['agreement'] is False
    assert contrast['external']['chosen'] == 'right' and contrast['agreement'] is True
    assert contrast['external']['reversed'] is True
    assert contrast['external']['ref']['uri'].startswith('hoard://dorian/comparison/')
    assert contrast['external']['reason'] == 'External reason.'
    assert contrast['owner'] == {'chosen': 'right', 'reason': 'Owner reason.', 'prompt': 'Owner prompt.'}


def test_archived_owner_review_keeps_the_receipt_reply_and_source_links(memory, provider, monkeypatch):
    item = card(memory)
    first = complete(memory, preview(memory, provider[1], preferred_card_id=item['id']))
    second = complete(memory, preview(memory, provider[1], preferred_card_id=item['id']))
    saved = save_owner_style_review(memory, item['id'], OwnerStyleInput(
        chosen='right', reason='A fictional preference.', left_id=first['id'], right_id=second['id'],
    ))
    calls = []

    def call(app, tool, args, **options):
        assert (app, tool) == ('kafka', 'doc_add_text')
        calls.append(args)
        return {'ok': True, 'result': {'documents': [{'id': 'synthetic-owner-judgment'}]}}

    monkeypatch.setattr(family, 'call', call)
    expected = {'ok': True, 'uri': 'hoard://kafka/document/synthetic-owner-judgment'}
    assert archive_owner_style_review(memory, item['id'], saved['request_id']) == expected
    assert archive_owner_style_review(memory, item['id'], saved['request_id']) == expected
    assert len(calls) == 1
    review = read_owner_style_review(memory, item['id'], saved['request_id'])
    assert review['archive_uri'] == expected['uri']
    report = calls[0]['text']
    assert report.endswith(review['ref']['uri'])
    assert report.index('hoard://dorian/turn/' + first['id']) < report.index('hoard://dorian/turn/' + second['id'])
    assert review['receipt']['details']['examples'][0]['source']['uri'] in report
    assert 'A fictional preference.' in report


def test_archive_external_style_judgment_attributes_and_links_the_exact_result(memory, provider, monkeypatch):
    item = card(memory)
    first, second = [
        complete(memory, preview(memory, provider[1], preferred_card_id=item['id']))
        for _ in range(2)
    ]
    calls = []
    artifact = {'uri': 'hoard://atlas/file/fictional-judgment', 'revision': 'fictional-r1', 'locator': 'section:choice'}

    def call(app, tool, args, **options):
        if (app, tool) == ('hyde', 'compare_style_pair'):
            return {'ok': True, 'result': {
                'status': 'done', 'request_id': args['request_id'], 'result': artifact,
                'details': {'chosen': 'left', 'reason': 'Fictional external reason.'},
            }}
        assert (app, tool) == ('kafka', 'doc_add_text')
        calls.append(args)
        return {'ok': True, 'result': {'documents': [{'id': 'fictional-external-report'}]}}

    monkeypatch.setattr(family, 'call', call)
    sent = send_style(memory, item['id'], StyleInput(
        project=Ref(uri='hoard://atlas/project/example', revision='project-r1'),
        left_id=first['id'], right_id=second['id'], prompt='Fictional external question.',
    ), 'personal')
    expected = {'ok': True, 'uri': 'hoard://kafka/document/fictional-external-report'}
    assert archive_external_style_judgment(memory, item['id'], sent['request_id']) == expected
    assert archive_external_style_judgment(memory, item['id'], sent['request_id']) == expected
    assert len(calls) == 1
    delivery = material(memory, item['id'])['deliveries'][0]
    assert delivery['archive_uri'] == expected['uri']
    report = calls[0]['text']
    assert report.startswith('Juicio externo\n')
    assert report.endswith('hoard://dorian/comparison/' + delivery['id'])
    assert 'hoard://atlas/file/fictional-judgment#section:choice (revisión fictional-r1)' in report
    assert report.index('hoard://dorian/turn/' + first['id']) < report.index('hoard://dorian/turn/' + second['id'])
    assert item['text'] in report
    assert 'Fictional external question.' in report and 'Fictional external reason.' in report


def test_reads_ordered_variants_in_a_style_judgment_received_directly(memory, provider, monkeypatch):
    item = card(memory)
    sibling = card(memory, source_id=item['source_id'])
    complete(memory, preview(memory, provider[1], preferred_card_id=item['id']))
    prepared = material(memory, item['id'])
    local = prepared['replies'][0]
    external = {'uri': 'hoard://atlas/file/fictional-variant', 'revision': 'fictional-r1', 'locator': 'section:reply'}
    pair = {'left': external, 'right': local['ref']}
    text = json.dumps({'variants': pair, 'chosen': 'right', 'reason': 'Fictional reason.'})
    digest = sha256(text.encode()).hexdigest()
    document = {'uri': 'hoard://atlas/file/fictional-judgment', 'revision': 'sha256:' + digest, 'locator': 'section:choice'}

    def call(app, tool, args, **options):
        assert (app, tool, args) == ('atlas', 'atlas_file_preview', {'file_id': 'fictional-judgment'})
        return {'ok': True, 'result': {'state': 'ready', 'truncated': False, 'text': text}}

    monkeypatch.setattr(family, 'call', call)
    receipt = attach(memory, AttachRequest(
        v=1, request_id='fictional-incoming-judgment', flow_id='fictional-flow', origin=Ref(**document),
        scope={'sphere': 'personal'}, project=Ref(uri='hoard://atlas/project/example', revision='project-r1'),
        payload={'card': prepared['card'], 'chosen': 'right', 'reason': 'Fictional reason.',
                 'comparison': {'file': document, 'mime': 'application/json', 'size_bytes': len(text.encode()), 'sha256': digest}},
    ))
    result = read_attached_style_pair(memory, item['id'], receipt['request_id'])
    assert result['variants'] == pair
    assert result['inputs']['right']['ref'] == local['ref']
    assert result['inputs']['right']['text'] == local['text']
    assert 'left' not in result['inputs']
    with pytest.raises(DomainError, match='not_found'):
        read_attached_style_pair(memory, sibling['id'], receipt['request_id'])


def test_attach_returned_style_judgment_once_to_the_originating_card(memory, provider, monkeypatch):
    chosen = card(memory)
    sibling = card(memory, source_id=chosen['source_id'])
    first = complete(memory, preview(memory, provider[1], preferred_card_id=chosen['id']))
    second = complete(memory, preview(memory, provider[1], preferred_card_id=sibling['id']))
    calls = []
    document = {}
    preview_text = ''

    def call(app, tool, args, **options):
        nonlocal preview_text
        calls.append((app, tool))
        if tool == 'compare_style_pair':
            preview_text = json.dumps({
                'chosen': 'tie', 'reason': 'Both use the invented wording.', 'variants': args['payload']['variants'],
            })
            document.update(uri='hoard://atlas/file/synthetic-judgment', locator='section:judgment',
                            revision='sha256:' + sha256(preview_text.encode()).hexdigest())
            return {'ok': True, 'result': {
                'status': 'done', 'request_id': args['request_id'], 'result': document, 'outputs': [document],
            }}
        if tool == 'atlas_file_resolve':
            return {'ok': True, 'result': {'file': {
                'uri': document['uri'], 'revision': document['revision'], 'exists': True, 'size': len(preview_text.encode()),
            }}}
        return {'ok': True, 'result': {'state': 'ready', 'truncated': False, 'text': preview_text}}

    monkeypatch.setattr(family, 'call', call)
    sent = send_style(memory, chosen['id'], StyleInput(
        project=Ref(uri='hoard://atlas/project/example', revision='project-r1'),
        left_id=first['id'], right_id=second['id'], prompt='An invented comparison.',
    ), 'personal')
    expected = {'ref': document, 'chosen': 'tie', 'reason': 'Both use the invented wording.'}
    assert read_style_judgment(memory, chosen['id'], sent['request_id']) == expected
    assert len(material(memory, chosen['id'])['deliveries']) == 1
    attached = attach_style_result(memory, chosen['id'], sent['request_id'])
    assert attached['details']['chosen'] == 'tie'
    assert attached['outputs'] == [document]
    assert attached['result']['uri'] == 'hoard://dorian/card/' + chosen['id']
    assert attach_style_result(memory, chosen['id'], sent['request_id']) == attached
    assert read_style_judgment(memory, chosen['id'], sent['request_id']) == expected
    attached_view, sent_view = material(memory, chosen['id'])['deliveries']
    overview = {item['id']: item for item in list_comparison_deliveries(memory)['deliveries']}
    for current, other in ((attached_view, sent_view), (sent_view, attached_view)):
        linked = [{'id': other['id'], 'ref': overview[other['id']]['ref']}]
        assert current['related_receipts'] == linked
        assert overview[current['id']]['related_receipts'] == linked
    assert sent_view['attached']
    assert material(memory, sibling['id'])['deliveries'] == []
    assert calls == [('hyde', 'compare_style_pair')] + [
        ('atlas', 'atlas_file_resolve'), ('atlas', 'atlas_file_preview'),
    ] * 2


def test_comparison_input_resolves_the_exact_submitted_reply_and_source(memory, provider, monkeypatch):
    item = card(memory)
    first = complete(memory, preview(memory, provider[1]))
    second = complete(memory, preview(memory, provider[1]))
    other = complete(memory, preview(memory, provider[1]))
    monkeypatch.setattr(family, 'call', lambda app, tool, args, **_: {
        'ok': True, 'result': {'status': 'pending', 'request_id': args['request_id'], 'job_id': 'synthetic'},
    })
    prepared = material(memory, item['id'])
    receipt = send_style(memory, item['id'], StyleInput(
        project=Ref(uri='hoard://atlas/project/example', revision='project-r1'),
        left_id=first['id'], right_id=second['id'], prompt='An invented comparison.',
    ), 'personal')
    replies = {entry['id']: entry['ref'] for entry in prepared['replies']}
    query = ComparisonInputQuery(request_id=receipt['request_id'], ref=replies[first['id']])
    reply = read_comparison_input(memory, query)
    assert reply['ref'] == replies[first['id']] and reply['text'] == first['answer']['text']
    source = read_comparison_input(memory, query.model_copy(update={
        'ref': Ref.model_validate(prepared['examples'][0]['source']),
    }))
    assert source['kind'] == 'source' and source['text'] == item['text']
    with pytest.raises(DomainError, match='not_found'):
        read_comparison_input(memory, query.model_copy(update={'ref': Ref.model_validate(replies[other['id']])}))


def test_comparison_projects_use_catalogue_or_remembered_revisions_without_local_paths(memory, monkeypatch):
    item = card(memory)
    chosen = material(memory, item['id'])['card']
    project = {'uri': 'hoard://atlas/project/earlier', 'revision': 'earlier-r1'}
    document = {'uri': 'hoard://atlas/file/fictional', 'revision': 'file-r1'}
    attach(memory, AttachRequest(
        v=1, request_id='synthetic-receipt', flow_id='synthetic-flow', origin=document,
        scope={'sphere': 'personal'}, project=project, payload={
            'card': chosen, 'chosen': 'left', 'reason': 'Fictional comparison.',
            'comparison': {'file': document, 'mime': 'application/json', 'sha256': 'a' * 64, 'size_bytes': 3},
        },
    ))
    calls = []

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        return {'ok': True, 'result': {'projects': [
            {'id': 'earlier', 'name': 'Earlier experiment', 'path': 'fixture-private-path'},
            {'id': 'versioned', 'name': 'Versioned experiment', 'revision': 'native-r2'},
            {'id': 'new', 'name': 'New experiment'},
        ]}}

    monkeypatch.setattr(family, 'call', call)
    assert comparison_projects(memory, item['id'], 'personal') == {'projects': [
        {'name': 'Earlier experiment', 'ref': project, 'remembered': True},
        {'name': 'Versioned experiment', 'ref': {'uri': 'hoard://atlas/project/versioned', 'revision': 'native-r2'},
         'remembered': False},
        {'name': 'New experiment', 'ref': {'uri': 'hoard://atlas/project/new', 'revision': ''}, 'remembered': False},
    ]}
    assert calls == [('atlas', 'atlas_projects', {'sphere': 'personal'})]


def test_comparison_catalogue_resolves_the_selected_file_revision(tmp_path, monkeypatch):
    uri = 'hoard://atlas/file/fictional-procedure'

    def call(app, tool, args, timeout):
        assert app == 'atlas'
        if tool == 'atlas_files_search':
            assert args == {'project_id': 'example', 'query': 'procedure', 'availability': 'present', 'limit': 12, 'offset': 0}
            return {'ok': True, 'result': {'files': [
                {'uri': uri, 'title': 'Fictional procedure', 'revision': 'stale-revision'},
            ], 'has_more': True}}
        assert tool == 'atlas_file_resolve' and args == {'file_id': 'fictional-procedure'}
        return {'ok': True, 'result': {'file': {'uri': uri, 'exists': True, 'revision': 'current-revision'}}}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        search = client.post('/api/reflection/comparison-files', json={
            'project_uri': 'hoard://atlas/project/example', 'query': ' procedure ',
        })
        assert search.json() == {'files': [{'uri': uri, 'title': 'Fictional procedure'}], 'next_offset': 1}
        selected = client.post('/api/reflection/comparison-file', json={'uri': uri})
        assert selected.json() == {'uri': uri, 'revision': 'current-revision'}


def test_evaluation_file_preview_asks_atlas_for_the_saved_revision(memory, monkeypatch):
    item = card(memory)
    input_ref = {'uri': 'hoard://atlas/file/fictional-input', 'revision': 'fictional-r1', 'locator': 'section:intro'}
    expected = {'uri': 'hoard://atlas/file/fictional-expected', 'revision': 'fictional-r2'}
    external = {'uri': 'hoard://galton/run/fictional-output', 'revision': 'run-r1'}
    previews = []

    def call(app, tool, args, **options):
        if (app, tool) == ('pygmalion', 'evaluate_procedure_pair'):
            return {'ok': True, 'result': {
                'status': 'done', 'request_id': args['request_id'], 'result': external,
                'details': {'cases': [{'key': 'synthetic case', 'left_output': external}]},
            }}
        assert (app, tool) == ('atlas', 'atlas_file_preview')
        previews.append(args)
        result = {'state': 'partial', 'text': 'Fictional fragment.'} if args['file_id'] == 'fictional-input' else {'state': 'unavailable'}
        return {'ok': True, 'result': result}

    monkeypatch.setattr(family, 'call', call)
    receipt = send_procedures(memory, item['id'], ProcedureInput(
        project=Ref(uri='hoard://atlas/project/example', revision='project-r1'),
        variants={'left': input_ref, 'right': expected},
        cases=[{'key': 'synthetic case', 'input': input_ref, 'expected': expected}],
        success=[{'key': 'status', 'field': 'status', 'op': 'eq', 'expected': 'ready'}],
    ), 'personal')
    identity = (memory, item['id'], receipt['request_id'], 'synthetic case')
    assert read_evaluation_file_preview(*identity, 'input') == {
        'state': 'ready', 'ref': input_ref, 'text': 'Fictional fragment.', 'truncated': True,
    }
    assert read_evaluation_file_preview(*identity, 'expected') == {'state': 'unavailable', 'ref': expected}
    assert read_evaluation_file_preview(*identity, 'left_output') == {'state': 'unavailable', 'ref': external}
    assert previews == [{'file_id': 'fictional-input', 'revision': 'fictional-r1'},
                        {'file_id': 'fictional-expected', 'revision': 'fictional-r2'}]


def test_procedure_progress_compares_only_cases_with_the_same_inputs_and_criteria(memory, monkeypatch):
    item = card(memory)

    def file(name, version='r1'):
        return {'uri': 'hoard://atlas/file/' + name, 'revision': version}

    variants = {'left': file('procedure-a'), 'right': file('procedure-b')}
    cases = [{'key': key, 'input': file('input'), 'expected': file('expected')} for key in ('shared case', 'changed')]
    success = [{'key': 'status', 'field': 'status', 'op': 'eq', 'expected': 'ready'}]
    outcomes = iter([(False, True), (True, False), (False, False), (True, None)])

    def call(app, tool, args, **options):
        assert (app, tool) == ('pygmalion', 'evaluate_procedure_pair')
        left, right = next(outcomes)
        return {'ok': True, 'result': {
            'status': 'done', 'request_id': args['request_id'],
            'result': {'uri': 'hoard://galton/run/fictional', 'revision': 'fictional-r1'},
            'details': {'cases': [{'key': case['key'], 'left_pass': left, 'right_pass': right}
                                  for case in args['payload']['cases']]},
        }}

    monkeypatch.setattr(family, 'call', call)
    project = Ref(uri='hoard://atlas/project/example', revision='project-r1')

    def evaluate(draft_id, tests, checks=None):
        return send_procedures(memory, item['id'], ProcedureInput(
            project=project, variants=variants, cases=tests, success=checks or success, draft_id=draft_id,
        ), 'personal')

    original = evaluate('original', cases)
    repeated = evaluate('repeated', cases)
    evaluate('different-criterion', cases, [{**success[0], 'expected': 'different'}])
    current = evaluate('current', [cases[0], {**cases[1], 'input': file('input', 'r2')}])

    progress = read_procedure_progress(memory, item['id'], current['request_id'])
    assert [match['request_id'] for match in progress['matches']] == [repeated['request_id'], original['request_id']]
    assert progress['baseline']['request_id'] == repeated['request_id']
    assert progress['total_cases'] == 2 and progress['changed_cases'] == 1
    earlier = read_procedure_progress(memory, item['id'], current['request_id'], original['request_id'])
    shared, = earlier['cases']
    assert shared['key'] == 'shared case'
    assert shared['before'] == {'left': False, 'right': True}
    assert shared['after'] == {'left': True, 'right': None}
    assert shared['changes'] == {'left': 'improved', 'right': 'unreported'}
    assert earlier['change_counts'] == {'improved': 1, 'regressed': 0, 'reported': 0, 'unreported': 1}
    assert shared['before_ref']['locator'] == shared['after_ref']['locator'] == 'case:shared case'
    assert shared['before_ref']['uri'] != shared['after_ref']['uri']


def test_procedure_comparison_keeps_cases_checks_and_the_result_ref(memory, monkeypatch):
    item = card(memory)
    calls = []
    output = {'uri': 'hoard://galton/run/synthetic', 'revision': 'fictional-r3', 'locator': 'case:1'}

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        return {'ok': True, 'result': {
            'status': 'done', 'request_id': args['request_id'], 'result': output, 'outputs': [output],
            'details': {'cases': [{'key': 'synthetic', 'left_pass': True, 'right_pass': False,
                                   'left_output': output, 'right_output': output}]},
        }}

    monkeypatch.setattr(family, 'call', call)
    def ref(name):
        return {'uri': 'hoard://atlas/file/' + name, 'revision': 'fictional-r1'}

    payload = {
        'variants': {'left': ref('procedure-a'), 'right': ref('procedure-b')},
        'cases': [
            {'key': 'unreported', 'input': ref('another-case'), 'expected': ref('another-expected')},
            {'key': 'synthetic', 'input': ref('case'), 'expected': ref('expected')},
        ],
        'success': [{'key': 'result', 'field': '/error', 'op': 'eq', 'expected': None}],
    }
    data = ProcedureInput(project=Ref(uri='hoard://atlas/project/example', revision='project-r1'), **payload)
    receipt = send_procedures(memory, item['id'], data, 'personal')
    assert calls[0][:2] == ('pygmalion', 'evaluate_procedure_pair')
    assert calls[0][2]['payload'] == payload
    assert receipt['result'] == output and receipt['details']['cases'][0]['right_pass'] is False
    delivery = list_comparison_deliveries(memory)['deliveries'][0]
    assert delivery['case_counts'] == {'cases': 2, 'issues': 2}
    assert delivery['case_keys'] == [case['key'] for case in payload['cases']]
    assert set_evaluation_name(memory, item['id'], receipt['request_id'], '  Fictional baseline  ') == {
        'evaluation_name': 'Fictional baseline',
    }
    named = list_comparison_deliveries(memory)['deliveries'][0]
    assert named['evaluation_name'] == 'Fictional baseline' and named['ref'] == delivery['ref']
    assert read_procedure_evaluation(memory, item['id'], receipt['request_id'])['evaluation_name'] == 'Fictional baseline'
    set_evaluation_name(memory, item['id'], receipt['request_id'], '')
    assert 'evaluation_name' not in list_comparison_deliveries(memory)['deliveries'][0]
    evaluation = {
        'cases': [
            {**payload['cases'][0], 'left_pass': None, 'right_pass': None, 'left_output': None, 'right_output': None},
            {**payload['cases'][1], 'left_pass': True, 'right_pass': False, 'left_output': output, 'right_output': output},
        ],
        'left_passes': 1, 'right_passes': 0, 'unreported': 1,
    }
    assert material(memory, item['id'])['deliveries'] == [
        {'id': delivery['id'], 'operation': 'evaluate_procedure_pair', 'receipt': receipt, 'variants': payload['variants'],
         'evaluation': evaluation,
         'configuration': {'project': data.project.model_dump(exclude_none=True),
                           'cases': payload['cases'], 'success': payload['success']}},
    ]
    reviewed = read_procedure_evaluation(memory, item['id'], receipt['request_id'])
    assert reviewed['evaluation'] == {
        **evaluation,
        'cases': [{**case, 'ref': {**reviewed['ref'], 'locator': 'case:' + case['key']}} for case in evaluation['cases']],
    }

    rerun = data.model_copy(update={'draft_id': 'synthetic-new-draft'})
    fresh = send_procedures(memory, item['id'], rerun, 'personal')
    assert fresh['request_id'] != receipt['request_id']
    assert calls[1][2]['payload'] == payload
    assert send_procedures(memory, item['id'], rerun, 'personal') == fresh
    assert len(calls) == 2


def test_archived_procedure_progress_keeps_each_baseline_and_exact_case_links(memory, monkeypatch):
    item = card(memory)
    file = {'uri': 'hoard://atlas/file/fictional', 'revision': 'fictional-r1'}
    filings = []

    def call(app, tool, args, **options):
        if (app, tool) == ('pygmalion', 'evaluate_procedure_pair'):
            return {'ok': True, 'result': {
                'status': 'done', 'request_id': args['request_id'],
                'result': {'uri': 'hoard://galton/run/' + args['request_id'], 'revision': 'run-r1'},
                'details': {'cases': [{'key': 'synthetic case', 'left_pass': True, 'right_pass': False}]},
            }}
        assert (app, tool) == ('kafka', 'doc_add_text')
        filings.append(args['text'])
        return {'ok': True, 'result': {'documents': [{'id': f'fictional-report-{len(filings)}'}]}}

    monkeypatch.setattr(family, 'call', call)
    draft = ProcedureInput(
        project=Ref(uri='hoard://atlas/project/example', revision='project-r1'),
        variants={'left': file, 'right': file},
        cases=[{'key': 'synthetic case', 'input': file, 'expected': file}],
        success=[{'key': 'status', 'field': 'status', 'op': 'eq', 'expected': 'ready'}],
    )
    first, second, current = [
        send_procedures(memory, item['id'], draft.model_copy(update={'draft_id': str(index)}), 'personal')['request_id']
        for index in range(3)
    ]

    initial = archive_procedure_progress(memory, item['id'], current, first)
    assert archive_procedure_progress(memory, item['id'], current, first) == initial
    different = archive_procedure_progress(memory, item['id'], current, second)
    assert initial['uri'] != different['uri'] and len(filings) == 2

    set_evaluation_name(memory, item['id'], first, 'Fictional baseline')
    overview = list_comparison_deliveries(memory)['deliveries']
    assert [item['receipt']['request_id'] for item in overview if 'archived_contrasts' in item] == [current]
    listed = next(item for item in overview if item['receipt']['request_id'] == current)
    assert listed['archived_contrasts'] == [
        {'previous_request_id': baseline, 'archive_uri': expected['uri'],
         'ref': {**listed['ref'], 'locator': 'against:' + baseline},
         **({'previous_name': 'Fictional baseline'} if baseline == first else {})}
        for baseline, expected in ((second, different), (first, initial))
    ]

    current_ref = read_procedure_evaluation(memory, item['id'], current)['ref']['uri']
    for baseline, expected, report in zip((first, second), (initial, different), filings):
        progress = read_procedure_progress(memory, item['id'], current, baseline)
        previous_uri = progress['baseline']['ref']['uri']
        assert progress['baseline']['archive_uri'] == expected['uri']
        assert progress['baseline'].get('evaluation_name') == ('Fictional baseline' if baseline == first else None)
        assert report.endswith(current_ref)
        assert progress['ref']['locator'] == 'against:' + baseline
        assert current_ref + '#against:' + baseline in report
        assert current_ref + '#case:synthetic%20case' in report
        assert previous_uri + '#case:synthetic%20case' in report
        assert 'Antes · A cumple · B no cumple' in report
        assert 'Ahora · A cumple · B no cumple' in report


def test_archived_evaluation_keeps_the_report_and_source_addresses(memory, monkeypatch):
    item = card(memory)
    calls = []
    run = {'uri': 'hoard://galton/run/fictional', 'revision': 'fictional-r3', 'locator': 'case:1'}
    document_uri = 'hoard://kafka/document/synthetic-report'

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        if tool == 'doc_add_text':
            return {'ok': True, 'result': {'documents': [{'id': 'synthetic-report'}]}}
        return {'ok': True, 'result': {
            'status': 'done', 'request_id': args['request_id'], 'result': run,
            'details': {'cases': [{'key': 'synthetic', 'left_pass': True, 'right_pass': False}]},
        }}

    monkeypatch.setattr(family, 'call', call)
    def file(name):
        return {'uri': 'hoard://atlas/file/' + name, 'revision': 'example-r1'}

    request = ProcedureInput(
        project={'uri': 'hoard://atlas/project/example', 'revision': 'project-r1'},
        variants={'left': file('procedure-a'), 'right': file('procedure-b')},
        cases=[{'key': 'synthetic', 'input': file('input'), 'expected': file('expected')}],
        success=[{'key': 'ready', 'field': '/ready', 'op': 'eq', 'expected': True}],
    )
    saved = send_procedures(memory, item['id'], request, 'personal')
    expected = {'ok': True, 'uri': document_uri}
    assert archive_procedure_evaluation(memory, item['id'], saved['request_id']) == expected
    assert archive_procedure_evaluation(memory, item['id'], saved['request_id']) == expected
    assert [(app, tool) for app, tool, _ in calls] == [('pygmalion', 'evaluate_procedure_pair'), ('kafka', 'doc_add_text')]
    report = calls[1][2]['text']
    delivery = read_procedure_evaluation(memory, item['id'], saved['request_id'])
    assert delivery['archive_uri'] == document_uri
    listed = list_comparison_deliveries(memory)['deliveries'][0]
    assert listed['archive_uri'] == document_uri
    assert report.endswith(delivery['ref']['uri'])
    assert delivery['ref']['uri'] + '#case:synthetic' in report
    assert 'hoard://galton/run/fictional#case:1' in report
    assert '/ready eq true' in report and 'A cumple 1 de 1' in report


def test_preview_prioritizes_the_memory_selected_in_the_archive(memory, provider):
    ranked = memory.add_card(CardInput(title='Qué diría', text='Qué diría en esta situación.'))
    memory.review_card(ranked['id'], CardReview(state='confirmed'))
    chosen = memory.add_card(CardInput(title='Synthetic lighthouse', text='A remembered afternoon.'))
    memory.review_card(chosen['id'], CardReview(state='confirmed'))
    assert preview(memory, provider[1])['payload']['evidence'][0]['id'] == ranked['id']
    assert preview(memory, provider[1], preferred_card_id=chosen['id'])['payload']['evidence'][0]['id'] == chosen['id']
    memory.review_card(chosen['id'], CardReview(state='proposed'))
    assert [item['id'] for item in preview(memory, provider[1], preferred_card_id=chosen['id'])['payload']['evidence']] == [ranked['id']]


def test_expression_needs_literal_source_and_retains_attribution(memory,provider):
    with pytest.raises(ValidationError):
        CardInput(kind='voice',title='x',text='Original',expression=ExpressionPattern(exact_examples=['Invented']))
    c=card(memory,kind='voice',attribution='attributed',author='Synthetic child',expression=ExpressionPattern(
        exact_examples=['vamos por partes'],relationship='family',frequency='sometimes',avoid_when='grief'))
    evidence=preview(memory,provider[1])['payload']['evidence'][0]
    assert evidence['id']==c['id'] and evidence['attribution']=='attributed'
    assert evidence['expression']['frequency']=='sometimes'
    assert evidence['expression']['avoid_when']=='grief'
    assert memory.search('vamos')['matches']==[]


def test_unreviewed_and_other_recipient_style_excluded(memory,provider):
    memory.add_card(CardInput(kind='voice',title='private',text='Unreviewed phrase'))
    own=card(memory,kind='voice',audiences=['daughter'])
    p={k:v for k,v in provider[1].items() if k!='has_key'}
    args=ChatPreviewInput(question='Hi',provider_id=p['id'])
    assert len(memory.preview(args,p,'daughter')['payload']['evidence'])==1
    assert memory.preview(args,p,'son')['payload']['evidence']==[]
    memory.review_card(own['id'],CardReview(state='proposed'))
    assert memory.preview(args,p,'daughter')['payload']['evidence']==[]


@pytest.mark.parametrize('operation',['source','card','review','profile'])
def test_forgetting_purges_context_and_generated_history(memory,provider,operation):
    c=card(memory,kind='voice')
    p=preview(memory,provider[1]);complete(memory,p)
    followup=preview(memory,provider[1],conversation_id=p['conversation_id'])
    assert followup['payload']['history']
    if operation=='source': memory.delete_source(c['source_id'])
    elif operation=='card': memory.delete_card(c['id'])
    elif operation=='review': memory.review_card(c['id'],CardReview(state='proposed'))
    else: memory.save_persona(PersonaInput(name='Changed',consent=True))
    assert memory.conversations()==[]
    with memory.connect() as db:
        assert db.execute('SELECT count(*) FROM packets').fetchone()[0]==0
    with pytest.raises(DomainError,match='context_expired'):
        memory.prepared(followup['id'],followup['digest'])


def test_unsupported_predictions_and_false_citations_rejected(memory,provider):
    card(memory); p=preview(memory,provider[1]);packet=memory.prepared(p['id'],p['digest']);memory.begin_send(p['id'])
    for answer in [ReflectionAnswer(text='Fact',kind='documented_memory'),
                   ReflectionAnswer(text='Choice',kind='prediction',uncertainty='Maybe'),
                   ReflectionAnswer(text='Choice',kind='prediction',citations=['nonexistent'])]:
        with pytest.raises(DomainError,match='unsupported_model_claim'): memory.complete(packet,answer,{})
    with pytest.raises(DomainError,match='prediction_uncertainty_required'):
        memory.complete(packet,ReflectionAnswer(text='Choice',kind='prediction',citations=[p['payload']['evidence'][0]['id']]),{})


def test_source_deletion_preview_counts_actual_reflection_cascade_and_rolls_back(memory,provider):
    c=card(memory,kind='voice'); p=preview(memory,provider[1]);complete(memory,p)
    result=memory.delete_source(c['source_id'],dry_run=True)
    assert result['cards']==1 and result['turns']==1
    assert len(memory.conversations())==1 and len(memory.cards())==1
    assert memory.delete_source(c['source_id'])==result
    assert memory.cards()==[] and memory.conversations()==[]


def test_destination_snapshot_prevents_silent_model_change(memory,provider):
    manager,settings=provider
    p=preview(memory,settings)
    manager.save(ProviderInput(name='Changed',model='different'),settings['id'])
    with pytest.raises(DomainError,match='provider_changed_preview_again'):
        asyncio.run(manager.generate(settings['id'],p['payload']))
    assert manager.list()['today']==[]


def test_provider_call_and_budget(memory,provider):
    manager,settings=provider
    manager.save(ProviderInput(name='Test local',model='test',calls_per_day=1),settings['id'])
    seen=[]
    def handler(request):
        seen.append(json.loads(request.content))
        return httpx.Response(200,json={'message':{'content':json.dumps({'text':'I do not know.','kind':'unknown','citations':[],'uncertainty':'No evidence'})},'prompt_eval_count':50,'eval_count':20})
    manager.transport=httpx.MockTransport(handler)
    p=preview(memory,manager.get_provider(settings['id']))
    answer,usage=asyncio.run(manager.generate(settings['id'],p['payload']))
    assert answer.kind=='unknown' and usage['output_tokens']==20
    assert seen[0]['stream'] is False and 'tools' not in seen[0]
    with pytest.raises(DomainError,match='provider_budget_exceeded'):
        asyncio.run(manager.generate(settings['id'],p['payload']))
    assert len(seen)==1


@pytest.mark.parametrize('url',['http://evil.example','http://127.0.0.1:1234/proxy','http://user:password@localhost','https://localhost'])
def test_provider_rejects_unapproved_destinations(provider,url):
    with pytest.raises(DomainError,match='provider_destination_denied'):
        provider[0].save(ProviderInput(name='Bad',model='x',base_url=url))


def test_owner_api_end_to_end_and_agent_cannot_use_it(tmp_path):
    app=create_app(tmp_path,test_mode=True)
    def handler(request):
        payload=json.loads(json.loads(request.content)['messages'][1]['content'])
        return httpx.Response(200,json={'message':{'content':json.dumps({'text':'Bueno, vamos por partes.','kind':'reflection','citations':[payload['evidence'][0]['id']],'uncertainty':''})}})
    app.state.providers.transport=httpx.MockTransport(handler)
    with TestClient(app) as client:
        client.get('/api/session');client.headers.update({'X-Hoard-Request':'1'})
        assert client.post('/api/reflection/persona',json={'name':'Synthetic','consent':True}).status_code==200
        c=client.post('/api/reflection/cards',json={'title':'Phrase','text':'Bueno, vamos por partes.','kind':'voice'}).json()
        assert client.post(f"/api/reflection/cards/{c['id']}/review",json={'state':'confirmed'}).status_code==200
        p=client.post('/api/providers',json={'name':'Local','model':'test'}).json()
        packet=client.post('/api/reflection/preview',json={'question':'What would I say?','provider_id':p['id']}).json()
        result=client.post('/api/reflection/send',json={'packet_id':packet['id'],'digest':packet['digest']})
        assert result.status_code==200,result.text
        assert result.json()['answer']['text']=='Bueno, vamos por partes.'
        assert client.post('/api/reflection/send',json={'packet_id':packet['id'],'digest':packet['digest']}).status_code==409
        assert client.get('/api/reflection',headers={'Authorization':'Bearer agent'}).status_code==403
        assert client.get('/api/reflection',headers={'X-Hoard-Space':'demo'}).json()['cards']==[]
        assert client.delete('/api/sources/'+c['source_id']).status_code==200
        assert client.get('/api/reflection').json()['conversations']==[]


def test_learned_choices_sealed_labels_and_forgetting(tmp_path):
    models=Decisions(tmp_path/'memory.db'); vault=DecisionVault(tmp_path/'heldout.db')
    options=[{'id':'a','label':'Walk','features':{'quiet':5,'crowds':0}}, {'id':'b','label':'Party','features':{'quiet':0,'crowds':5}}]
    episodes=[]
    for i in range(3):
        episodes.append(models.add_episode(EpisodeInput(domain='leisure',situation=f'Synthetic day {i}',options=options,chosen=['a'],reason='Quiet helps me rest.')))
    with pytest.raises(DomainError,match='insufficient_decisions'): models.fit('leisure')
    for e in episodes: models.review_card(e['card_id'],CardReview(state='confirmed'))
    model=models.fit('leisure')
    assert model['weights']['quiet']>0 and model['weights']['crowds']<0
    case=PredictInput(domain='leisure',situation='Held-out Saturday',options=options,model_id=model['id'])
    trial=vault.create(models,case)
    assert 'seal' not in trial and 'prediction' not in trial
    result=vault.answer(models,trial['id'],BlindAnswer(chosen=['a'],reason='HELDOUT_SECRET'))
    assert sha256(result['canonical_payload'].encode()).hexdigest()==trial['digest']
    assert result['agreement'] is True and result['brier']<result['uniform_brier']
    assert 'HELDOUT_SECRET' not in json.dumps(models.snapshot())
    assert 'HELDOUT_SECRET' not in json.dumps(models.cards())
    models.review_card(episodes[0]['card_id'],CardReview(state='proposed'))
    assert models.models()==[]
    vault.purge(models)
    assert vault.history(models)==[]


def test_mcp_reflection_permission_review_revocation_and_spaces(tmp_path):
    with TestClient(create_app(tmp_path,test_mode=True)) as client:
        client.get('/api/session');client.headers['X-Hoard-Request']='1'
        client.post('/api/agents/switch',json={'enabled':True})
        limited=client.post('/api/agents/grants',json={'name':'Limited','scopes':['context.read']}).json()
        allowed=client.post('/api/agents/grants',json={'name':'Reflection reader','scopes':['reflection.read']}).json()
        def call(token):
            return client.post('/agent/call',json={'tool':'read_reflection','arguments':{}},headers={'Authorization':'Bearer '+token})
        assert call(limited['token']).json()['error']=='scope_denied'
        assert call(allowed['token']).json()['profile'] is None
        client.post('/api/reflection/persona',json={'name':'Synthetic','consent':True})
        c=client.post('/api/reflection/cards',json={'title':'Style','text':'Bueno, vamos por partes.','kind':'voice','attribution':'attributed','author':'Synthetic relative'}).json()
        assert call(allowed['token']).json()['memories']==[]
        client.post('/api/reflection/cards/'+c['id']+'/review',json={'state':'confirmed'})
        previous=call(allowed['token']).json()
        assert previous['memories'][0]['attribution']=='attributed'
        assert 'conversations' not in previous
        client.delete('/api/sources/'+c['source_id'])
        fresh=call(allowed['token']).json()
        assert fresh['revision']!=previous['revision'] and fresh['memories']==[]
        client.delete('/api/agents/grants/'+allowed['id'])
        assert call(allowed['token']).status_code==401
