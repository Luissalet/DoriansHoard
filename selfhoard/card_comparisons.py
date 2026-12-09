"""Comparison material and family deliveries for reflection cards."""

from hashlib import sha256
import json
from urllib.parse import quote

from .store import DomainError


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def revision(value):
    return sha256(canonical(value).encode()).hexdigest()


def reference(kind, object_id, version):
    return {'uri': f'hoard://dorian/{kind}/' + quote(object_id, safe=''), 'revision': version}


def card_row(db, card_id):
    row = db.execute("""
        SELECT c.*, s.digest FROM cards c JOIN sources s ON s.id=c.source_id WHERE c.id=?
    """, (card_id,)).fetchone()
    if not row:
        raise DomainError('not_found', 404)
    return dict(row)


def card_ref(row):
    version = revision([row['source_id'], row['payload'], row['state']])
    return reference('card', row['id'], version)


def material(archive, card_id):
    with archive.connect() as db:
        row = card_row(db, card_id)
        turns = db.execute("""
            SELECT t.id, t.response, p.payload
            FROM packet_sources s JOIN packets p ON p.id=s.packet_id
            JOIN turns t ON t.packet_id=p.id
            WHERE s.source_id=? AND p.audience='owner' ORDER BY t.created_at DESC, t.id
        """, (row['source_id'],)).fetchall()
    card = json.loads(row['payload'])
    excerpts = (card.get('expression') or {}).get('exact_examples') or [card['text']]
    source = reference('source', row['source_id'], row['digest'])
    replies = []
    for turn in turns:
        answer = json.loads(turn['response'])
        payload = json.loads(turn['payload'])
        cited = [item for item in payload['evidence'] if item['id'] in answer['citations']
                 and item['source_id'] == row['source_id']]
        if cited:
            replies.append({
                'id': turn['id'],
                'ref': reference('turn', turn['id'], revision([payload['question'], answer])),
                'question': payload['question'],
                'text': answer['text'],
                'direct': any(item['id'] == card_id for item in cited),
            })
    return {'card': card_ref(row), 'examples': [{'source': source, 'excerpt': text} for text in excerpts],
            'replies': replies}
