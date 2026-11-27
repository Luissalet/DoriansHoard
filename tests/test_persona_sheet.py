"""Only an explicitly seeded, temporary demo archive and synthetic test text."""
import json
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from selfhoard.agents import AgentHub
from selfhoard.api import create_app
from selfhoard.decisions import Decisions
from selfhoard.persona_sheet import PersonaDocument, PersonaSheet


@pytest.fixture
def demo(tmp_path):
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        assert client.get('/api/session').status_code == 200
        client.headers.update({'X-Hoard-Request': '1', 'X-Hoard-Space': 'demo'})
        assert client.post('/api/demo').status_code == 200
        yield client, tmp_path / 'demo.sqlite3'


def success(response):
    assert response.status_code == 200, response.json()
    return response.json()


def consent(client, enabled=True):
    return success(client.patch('/api/reflection/persona', json={'consent': enabled}))


def allow(client, source, audience, *, text, origin='owner_text', start=0, end=None):
    return client.put(f'/api/persona/sources/{audience}/{source}', json={
        'origin': origin, 'owner_authored': True,
        'spans': [{'start': start, 'end': len(text) if end is None else end}],
    })


def add_source(client, text, kind='owner_statement', author='owner'):
    return success(client.post('/api/sources', json={
        'title': 'Synthetic persona fixture', 'text': text, 'kind': kind, 'author': author,
    }))['id']


def add_card(client, source, text, *, kind='criterion', audiences=(), feature=None,
             context='formal', examples=None, persona_trait=None, supporting_claims=()):
    body = {
        'kind': kind, 'title': 'Synthetic fixture', 'text': text, 'source_id': source,
        'audiences': list(audiences), 'supporting_claims': list(supporting_claims),
    }
    if persona_trait:
        body['persona_trait'] = persona_trait
    if feature:
        body['expression'] = {'feature': feature, 'context': context, 'exact_examples': examples or []}
    card = success(client.post('/api/reflection/cards', json=body))
    success(client.post(f"/api/reflection/cards/{card['id']}/review", json={'state': 'confirmed'}))
    return card['id']


def grant(client, scopes):
    return success(client.post('/api/agents/grants', json={'name': 'Synthetic caller', 'scopes': scopes}))


def call(client, credential, name, arguments, **headers):
    return client.post('/agent/call', headers={'Authorization': 'Bearer ' + credential['token'], **headers},
                       json={'tool': name, 'arguments': arguments})


def read(client, credential, audience):
    return success(call(client, credential, 'read_persona_sheet', {'audience': audience}))


def test_seeded_demo_has_reviewed_own_sources_without_preapproved_permissions(demo):
    client, _ = demo
    archive = success(client.get('/api/archive'))
    own = [source for source in archive['sources']
           if source['author'] == 'owner' and source['kind'] == 'owner_statement']
    assert len(own) == 2
    criteria = next(source for source in own if source['text'].startswith('🧭'))
    style = next(source for source in own if source is not criteria)
    prefix, _, passage = criteria['text'].partition('\r\n')
    assert passage and prefix
    assert success(client.get('/api/persona/sheets/owner'))['status'] == 'disabled'
    assert success(client.get('/api/persona/sources/owner'))['sources'] == []

    consent(client)
    for audience in ('owner', 'third_party'):
        success(allow(client, criteria['id'], audience, text=criteria['text'], start=len(prefix) + 2))
        success(allow(client, style['id'], audience, text=style['text']))
    owner = success(client.get('/api/persona/sheets/owner'))
    others = success(client.get('/api/persona/sheets/third_party'))
    assert {trait['kind'] for trait in owner['traits']} == {'criterion', 'verbal_style'}
    assert [trait['text'] for trait in others['traits']] == [passage]

    success(client.delete(f"/api/persona/sources/owner/{criteria['id']}"))
    success(client.post('/api/demo'))
    assert [trait['kind'] for trait in success(client.get('/api/persona/sheets/owner'))['traits']] == ['verbal_style']
    assert success(client.get('/api/persona/sheets/third_party')) == others
    revoked = success(client.get('/api/persona/sources/owner'))['events'][0]
    assert revoked['action'] == 'revoked' and set(revoked) == {'action', 'source_id', 'created_at'}


def test_persona_default_denial_and_agent_scopes(demo):
    client, archive = demo
    owner = grant(client, ['persona.owner.read'])
    third = grant(client, ['persona.third_party.read'])
    compatible = grant(client, ['reflection.read'])
    assert call(client, owner, 'read_persona_sheet', {'audience': 'owner'}).status_code == 403
    success(client.post('/api/agents/switch', json={'enabled': True}))
    empty = read(client, owner, 'owner')
    assert empty['status'] == 'disabled' and empty['traits'] == []
    assert call(client, owner, 'read_persona_sheet', {'audience': 'third_party'}).status_code == 403
    assert call(client, third, 'recall_persona_memory', {'audience': 'owner', 'query': 'prueba'}).status_code == 403
    assert call(client, compatible, 'read_persona_sheet', {'audience': 'owner'}).status_code == 403
    assert read(client, third, 'third_party')['disclose_digital_double'] is True
    assert success(call(client, owner, 'read_persona_sheet', {'audience': 'owner'}, **{
        'X-Hoard-Space': 'personal',
    }))['provenance']['archive'] == 'demo'

    source = add_source(client, 'Ficha sintética privada')
    denial = client.put(f'/api/persona/sources/owner/{source}',
                        headers={'Authorization': 'Bearer ' + owner['token']},
                        json={'origin': 'owner_text', 'owner_authored': True, 'spans': [{'start': 0, 'end': 6}]})
    assert denial.status_code == 403
    success(client.delete(f"/api/agents/grants/{owner['id']}"))
    assert call(client, owner, 'read_persona_sheet', {'audience': 'owner'}).status_code == 401
    with AgentHub(archive.with_name('agents.sqlite3')).connect() as db:
        db.execute("UPDATE grants SET expires_at='2000-01-01T00:00:00Z' WHERE id=?", (third['id'],))
    assert call(client, third, 'read_persona_sheet', {'audience': 'third_party'}).status_code == 401


def test_extractor_requires_individual_permission_and_exact_self_authored_style(demo):
    client, archive = demo
    consent(client)
    sample = 'Con calma, que el torno no tiene prisa.'
    src = add_source(client, sample)
    wanted = add_card(client, src, sample, kind='voice', feature='turn_of_phrase',
                      examples=['el torno no tiene prisa'])
    no_example = add_card(client, src, sample, kind='voice', feature='rhythm')
    unsupported = add_source(client, 'Un criterio sin permiso individual.')
    hidden = add_card(client, unsupported, 'Un criterio sin permiso individual.')
    third = add_source(client, 'Frase de otra voz.', kind='attributed', author='synthetic guest')
    assert allow(client, third, 'owner', text='Frase de otra voz.', origin='owner_microphone').status_code == 422

    # A single-owner span does not authorize the quoted third-party section of a transcript.
    own = 'Mi turno experimental.'
    quote = 'Otra voz propone más pruebas.'
    mixed = own + ' ' + quote
    mixed_id = add_source(client, mixed)
    intruder = add_card(client, mixed_id, quote, kind='voice', feature='catchphrase', examples=[quote])
    success(allow(client, mixed_id, 'owner', text=mixed, origin='owner_microphone', end=len(own)))
    success(allow(client, src, 'owner', text=sample, origin='owner_message'))

    # Model a legacy or malformed card with a valid source ID and an unsupported literal.
    invalid = add_card(client, src, sample, kind='voice', feature='humor', examples=[sample])
    with Decisions(archive).connect() as db:
        payload = json.loads(db.execute('SELECT payload FROM cards WHERE id=?', (invalid,)).fetchone()[0])
        payload['expression']['exact_examples'] = ['Esto jamás se escribió.']
        db.execute('UPDATE cards SET payload=? WHERE id=?', (json.dumps(payload), invalid))

    body = success(client.get('/api/persona/sheets/owner'))
    PersonaDocument.model_validate(body)
    assert [trait['id'] for trait in body['traits']] == [wanted]
    trait = body['traits'][0]
    assert trait['evidence'] == [{'source_id': src, 'card_id': wanted, 'origin': 'owner_message'}]
    assert trait['examples'] == [{'source_id': src, 'text': 'el torno no tiene prisa'}]
    assert trait['context'] == 'formal' and trait['confidence'] == 'moderate'
    assert {no_example, hidden, intruder, invalid}.isdisjoint({t['id'] for t in body['traits']})


def test_audience_versions_and_revocation_are_independent(demo):
    client, archive = demo
    consent(client)
    success(client.post('/api/agents/switch', json={'enabled': True}))
    credential = grant(client, ['persona.owner.read', 'persona.third_party.read'])
    original = 'Elijo el material ligero.'
    source_id = add_source(client, original)
    card = add_card(client, source_id, original, audiences=['third_party'], persona_trait='decision')
    for audience in ('owner', 'third_party'):
        success(allow(client, source_id, audience, text=original))
    solo = read(client, credential, 'owner')
    external = read(client, credential, 'third_party')
    assert [t['id'] for t in solo['traits']] == [card]
    assert [t['id'] for t in external['traits']] == [card]
    assert external['fingerprint'] != solo['fingerprint']
    success(allow(client, source_id, 'owner', text=original))
    assert read(client, credential, 'owner') == solo

    taste = 'Prefiero té sintético de menta.'
    taste_id = add_source(client, taste)
    add_card(client, taste_id, taste, persona_trait='taste')
    success(allow(client, taste_id, 'owner', text=taste))
    solo_changed = read(client, credential, 'owner')
    assert solo_changed['version'] == solo['version'] + 1
    assert {t['kind'] for t in solo_changed['traits']} == {'decision', 'taste'}
    assert read(client, credential, 'third_party') == external

    success(client.delete(f'/api/persona/sources/third_party/{source_id}'))
    revoked = read(client, credential, 'third_party')
    assert revoked['traits'] == []
    assert revoked['version'] == external['version'] + 1
    assert revoked['fingerprint'] != external['fingerprint']
    assert read(client, credential, 'owner') == solo_changed
    audit = success(client.get('/api/persona/sources/third_party'))
    assert audit['sources'] == []
    assert audit['events'][0]['action'] == 'revoked'
    assert set(audit['events'][0]) == {'source_id', 'action', 'created_at'}
    assert original not in json.dumps(audit)
    assert read(client, credential, 'third_party') == revoked

    # Revocation survives reopening the database and cannot reuse removed excerpts.
    assert PersonaSheet(Decisions(archive)).read('demo', 'third_party') == revoked
    success(client.delete(f'/api/sources/{source_id}'))
    deleted = read(client, credential, 'owner')
    assert {t['kind'] for t in deleted['traits']} == {'taste'}
    assert success(client.get('/api/persona/sources/owner'))['events'][0]['action'] == 'revoked'
    assert read(client, credential, 'third_party') == revoked
    consent(client, False)
    assert read(client, credential, 'owner')['traits'] == []


def test_recall_requires_authorized_citation_and_propagates_dependency_revocation(demo):
    client, _ = demo
    consent(client)
    success(client.post('/api/agents/switch', json={'enabled': True}))
    credential = grant(client, ['persona.owner.read'])

    def claim(text, dependencies=()):
        source_id = add_source(client, text)
        row = success(client.post('/api/claims', json={
            'source_id': source_id, 'text': text, 'quote': text, 'dependencies': list(dependencies),
        }))
        success(client.post(f"/api/claims/{row['id']}/review", json={'state': 'confirmed'}))
        success(allow(client, source_id, 'owner', text=text))
        return source_id, row['id']

    parent, anchor = claim('Guardé un mapa violeta de un ejercicio ficticio.')
    quote = 'El mapa indicaba un observatorio de papel.'
    source, item = claim(quote, [anchor])
    unknown = {'status': 'unknown', 'evidence': []}

    def recall(query):
        return success(call(client, credential, 'recall_persona_memory', {'audience': 'owner', 'query': query}))

    assert recall('vehículo antigravedad inexistente') == unknown
    found = recall('observatorio')
    assert found == {'status': 'evidence', 'evidence': [{
        'kind': 'owner_statement', 'claim_id': item, 'source_id': source, 'quote': quote,
    }]}
    success(client.delete(f'/api/persona/sources/owner/{parent}'))
    assert recall('observatorio') == unknown
    assert call(client, credential, 'recall_persona_memory', {'audience': 'owner', 'query': '   '}).status_code == 422


def test_committed_json_schema_matches_runtime_model():
    path = Path(__file__).parents[1] / 'docs' / 'persona-sheet.v1.schema.json'
    schema = json.loads(path.read_text(encoding='utf-8'))
    assert schema.pop('$schema') == 'https://json-schema.org/draft/2020-12/schema'
    assert schema.pop('$id') == 'urn:selfhoard:persona-sheet:v1'
    assert schema == PersonaDocument.model_json_schema()
