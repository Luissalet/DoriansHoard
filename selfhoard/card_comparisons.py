"""Comparison material and family deliveries for reflection cards."""

from hashlib import sha256
import json
from typing import Literal
from urllib.parse import quote, unquote

from .models import StrictModel
from .store import DomainError


class Ref(StrictModel):
    uri: str
    revision: str
    locator: str | None = None


class Asset(StrictModel):
    file: Ref
    mime: str
    sha256: str
    size_bytes: int


class Envelope(StrictModel):
    v: Literal[1]
    request_id: str
    flow_id: str
    origin: Ref
    scope: dict[str, str]
    project: Ref


class Attachment(StrictModel):
    card: Ref
    comparison: Asset
    chosen: Literal['left', 'right', 'tie']
    reason: str


class AttachRequest(Envelope):
    payload: Attachment


class DeliveryQuery(StrictModel):
    request_id: str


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
        deliveries = [
            {'operation': entry['operation'], 'receipt': json.loads(entry['receipt'])}
            for entry in db.execute("""
                SELECT operation, receipt FROM card_comparisons WHERE card_id=? ORDER BY rowid DESC
            """, (card_id,))
        ]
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
            'replies': replies, 'deliveries': deliveries}


def failure(request_id, code, retryable=False):
    return {'status': 'failed', 'request_id': request_id, 'code': code, 'retryable': retryable}


def previous_delivery(db, operation, origin, request_id):
    return db.execute("""
        SELECT fingerprint, receipt FROM card_comparisons WHERE operation=? AND origin=? AND request_id=?
    """, (operation, origin, request_id)).fetchone()


def save_delivery(db, card_id, operation, origin, request_id, fingerprint, receipt):
    db.execute("""
        INSERT INTO card_comparisons(card_id, operation, origin, request_id, fingerprint, receipt)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(operation, origin, request_id) DO UPDATE SET receipt=excluded.receipt
    """, (card_id, operation, origin, request_id, fingerprint, canonical(receipt)))


def attach(archive, data):
    operation = 'attach_style_comparison'
    request_id = data.request_id
    origin = data.origin.uri
    fingerprint = revision(data.model_dump(exclude_none=True))
    with archive.connect() as db:
        previous = previous_delivery(db, operation, origin, request_id)
        if previous:
            if previous['fingerprint'] != fingerprint:
                return failure(request_id, 'request_mismatch')
            return json.loads(previous['receipt'])
        prefix = 'hoard://dorian/card/'
        if not data.payload.card.uri.startswith(prefix):
            return failure(request_id, 'card_missing')
        card_id = unquote(data.payload.card.uri.removeprefix(prefix))
        try:
            row = card_row(db, card_id)
        except DomainError:
            return failure(request_id, 'card_missing')
        result = card_ref(row)
        if result['revision'] != data.payload.card.revision:
            return failure(request_id, 'revision_unavailable')
        if row['state'] != 'confirmed':
            return failure(request_id, 'card_not_reviewed')
        details = data.payload.model_dump(exclude_none=True)
        details.update(origin=data.origin.model_dump(exclude_none=True),
                       project=data.project.model_dump(exclude_none=True))
        receipt = {'status': 'done', 'request_id': request_id, 'result': result,
                   'outputs': [details['comparison']['file']], 'details': details}
        save_delivery(db, card_id, operation, origin, request_id, fingerprint, receipt)
        return receipt


def delivery_get(archive, request_id):
    with archive.connect() as db:
        row = db.execute("""
            SELECT receipt FROM card_comparisons
            WHERE operation='attach_style_comparison' AND request_id=? ORDER BY rowid DESC LIMIT 1
        """, (request_id,)).fetchone()
    return json.loads(row['receipt']) if row else {'status': 'missing', 'request_id': request_id}
