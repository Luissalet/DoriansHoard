"""Exercise the owner queue, candidate verification and publication on a seeded demo."""

import json

from selfhoard.decisions import Decisions
from selfhoard.style_proposals import Occurrence, verified_occurrences
from test_persona_sheet import add_source, allow, consent, demo, success


def scan(client, audience='owner'):
    return success(client.post(f'/api/persona/proposals/{audience}'))


def queue(client, audience='owner'):
    return [
        card for card in success(client.get('/api/reflection'))['cards']
        if card.get('style_proposal', {}).get('audience') == audience
    ]


def cue(cards, feature, literal):
    return next(item for item in cards if item['expression']['feature'] == feature
                and any(match['text'].casefold() == literal.casefold()
                        for match in item['style_proposal']['occurrences']))


def sheet(client, audience='owner'):
    return success(client.get(f'/api/persona/sheets/{audience}'))


def review(client, card, state):
    body = {'state': state}
    if state == 'confirmed':
        body['proposal_revision'] = card['style_proposal']['revision']
    return client.post(f"/api/reflection/cards/{card['id']}/review", json=body)


def permit(client, source_id, text, audience='owner', *, context='general', end=None):
    return success(client.put(f'/api/persona/sources/{audience}/{source_id}', json={
        'origin': 'owner_message', 'owner_authored': True,
        'spans': [{'start': 0, 'end': len(text) if end is None else end, 'context': context}],
    }))


def test_owner_queue_contains_only_authorized_exact_style_and_starts_pending(demo):
    client, archive = demo
    assert client.post('/api/persona/proposals/owner').status_code == 409
    consent(client)
    own = ('Bueno, sigo con cartón lunar. Bueno, guardo cartón lunar. '
           'Sin embargo, por favor revisa el papel. Sin embargo, por favor vuelve mañana. '
           'Es broma, dijo el robot. Es broma, respondió el muñeco.')
    visitor = ' O sea, el visitante eligió cuarzo. O sea, el visitante volvió.'
    mixed = add_source(client, own + visitor)
    permit(client, mixed, own + visitor, context='formal', end=len(own))
    add_source(client, 'Pues, reservé esta pieza. Pues, omití el resto.')
    foreign = add_source(client, 'A ver, habló la visita. A ver, dijo otra cosa.', kind='attributed')
    assert allow(client, foreign, 'owner', text='A ver, habló la visita. A ver, dijo otra cosa.').status_code == 422

    assert scan(client)['created'] > 0
    assert scan(client) == {'created': 0, 'updated': 0, 'audience': 'owner'}
    cards = queue(client)
    assert {item['expression']['feature'] for item in cards} == {
        'catchphrase', 'turn_of_phrase', 'rhythm', 'humor', 'register',
    }
    assert {item['state'] for item in cards} == {'proposed'}
    for item in cards:
        proposal = item['style_proposal']
        assert proposal['source_count'] == 1 and proposal['confidence'] == 'low'
        for match in proposal['occurrences']:
            assert match['source_id'] == mixed
            assert match['end'] <= len(own)
            assert own[match['start']:match['end']] == match['text']
    assert cue(cards, 'rhythm', 'Sin embargo')['style_proposal']['signal'] == 'connector'
    assert any(item['style_proposal']['signal'] == 'short' for item in cards)
    assert cue(cards, 'register', 'por favor')
    assert sheet(client)['traits'] == []
    chosen = cue(cards, 'catchphrase', 'Bueno')
    assert chosen['style_proposal']['contexts'] == ['formal']

    success(review(client, chosen, 'confirmed'))
    traits = sheet(client)['traits']
    assert [trait['id'] for trait in traits] == [chosen['id']]
    assert traits[0]['confidence'] == 'low'
    assert traits[0]['examples'] == [{'source_id': mixed, 'text': 'Bueno'}]
    assert sheet(client, 'third_party')['traits'] == []
    with Decisions(archive).connect() as db:
        payload = json.loads(db.execute('SELECT payload FROM cards WHERE id=?', (chosen['id'],)).fetchone()[0])
        assert payload['text'] == '' and payload['expression']['exact_examples'] == []

    success(review(client, chosen, 'proposed'))
    assert sheet(client)['traits'] == []


def test_review_counts_distinct_sources_and_contexts_then_revalidates_per_audience(demo):
    client, _ = demo
    consent(client)
    saved = []
    for tag, context in [('a', 'formal'), ('b', 'casual'), ('c', 'formal')]:
        words = f'Bueno, marca {tag}. Bueno, termina aquí.'
        source = add_source(client, words)
        for audience in ('owner', 'third_party'):
            permit(client, source, words, audience, context=context)
        saved.append(source)
        scan(client, 'third_party')
        item = cue(queue(client, 'third_party'), 'catchphrase', 'Bueno')
        assert item['style_proposal']['source_count'] == len(saved)
        assert item['style_proposal']['confidence'] == ['low', 'moderate', 'high'][len(saved) - 1]

    public = item
    success(review(client, public, 'confirmed'))
    scan(client)
    private = cue(queue(client), 'catchphrase', 'Bueno')
    success(review(client, private, 'confirmed'))
    before = sheet(client)
    initial_public = sheet(client, 'third_party')
    assert initial_public['traits'][0]['confidence'] == 'high'

    success(client.delete(f'/api/persona/sources/third_party/{saved[1]}'))
    current = sheet(client, 'third_party')
    assert current['traits'][0]['confidence'] == 'moderate'
    assert current['fingerprint'] != initial_public['fingerprint']
    assert {entry['source_id'] for entry in current['traits'][0]['examples']} == {saved[0], saved[2]}
    assert sheet(client) == before
    success(client.delete(f'/api/persona/sources/third_party/{saved[0]}'))
    assert sheet(client, 'third_party')['traits'][0]['confidence'] == 'low'


def test_altered_literal_or_empty_support_cannot_be_confirmed(demo):
    client, archive = demo
    consent(client)
    words = 'Bueno, cuento una luna. Bueno, vuelvo al dibujo.'
    source = add_source(client, words)
    permit(client, source, words)
    scan(client)
    card = cue(queue(client), 'catchphrase', 'Bueno')

    altered = Occurrence(source, 0, 5, 'Buena', 'general')
    with Decisions(archive).connect() as db:
        db.execute('UPDATE persona_style_proposals SET occurrences=? WHERE card_id=?',
                   (json.dumps([altered.reference()]), card['id']))
    assert card['id'] not in {item['id'] for item in queue(client)}
    result = review(client, card, 'confirmed')
    assert result.status_code == 409 and result.json()['error'] == 'persona_proposal_unverified'
    assert sheet(client)['traits'] == []


def test_unsupported_offset_cannot_point_to_a_matching_literal_elsewhere():
    source = {'text': 'Bueno. Bueno.', 'spans': [[0, 5]]}
    good = Occurrence('synthetic', 0, 5, 'Bueno', 'general')
    outside = Occurrence('synthetic', 7, 12, 'Bueno', 'general')
    assert verified_occurrences({'synthetic': source}, [good.reference(), outside.reference()]) == (good,)


def test_rejection_is_not_overwritten_by_a_retry_or_an_agent(demo):
    client, _ = demo
    consent(client)
    words = 'Bueno, pruebo. Bueno, repito.'
    source = add_source(client, words)
    permit(client, source, words)
    assert client.post('/api/persona/proposals/owner', headers={'Authorization': 'Bearer synthetic'}).status_code == 403
    scan(client)
    card = cue(queue(client), 'catchphrase', 'Bueno')
    success(review(client, card, 'rejected'))
    scan(client)
    assert cue(queue(client), 'catchphrase', 'Bueno')['state'] == 'rejected'
    assert review(client, card, 'confirmed').status_code == 409
    assert sheet(client)['traits'] == []


def test_all_literals_are_checked_within_one_authorized_range():
    source = {'text': 'o sea, seguimos', 'spans': [[0, 1, 'formal'], [2, 5, 'formal']]}
    split = Occurrence('synthetic', 0, 5, 'o sea', 'formal')
    assert verified_occurrences({'synthetic': source}, [split.reference()]) == ()


def test_confirmation_requires_the_evidence_revision_that_was_reviewed(demo):
    client, _ = demo
    consent(client)
    first = 'Bueno, abro el ensayo. Bueno, muevo el cartel.'
    second = 'Bueno, cierro el ensayo. Bueno, cambio de cartel.'
    permit(client, add_source(client, first), first, context='formal')
    scan(client)
    old = cue(queue(client), 'catchphrase', 'Bueno')
    permit(client, add_source(client, second), second, context='casual')
    assert scan(client)['updated'] > 0
    current = cue(queue(client), 'catchphrase', 'Bueno')
    assert old['id'] == current['id']
    assert old['style_proposal']['revision'] != current['style_proposal']['revision']

    denied = review(client, old, 'confirmed')
    assert denied.status_code == 409 and denied.json()['error'] == 'persona_proposal_changed'
    assert sheet(client)['traits'] == []
    success(review(client, current, 'confirmed'))
    assert sheet(client)['traits'][0]['confidence'] == 'moderate'
