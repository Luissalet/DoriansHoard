"""File style judgments with links to their evidence."""

import json

from .card_comparisons import (
    comparison_id, outgoing_comparison, read_owner_style_review, read_style_judgment, reference,
    remember_comparison_report, revision,
)
from .family_sources import describe_report_ref, file_document


def review_report(details, card, original=None):
    labels = {'left': 'Respuesta A', 'right': 'Respuesta B', 'tie': 'Empate'}
    lines = [
        'Juicio externo' if original else 'Valoración del propietario',
        'Elección · ' + labels[details['chosen']],
    ]
    if details.get('prompt'):
        lines.append('Pregunta · ' + details['prompt'])
    if details['reason']:
        lines.append('Motivo · ' + details['reason'])
    if original:
        lines.append('Archivo original · ' + describe_report_ref(original))
    lines.extend([
        '',
        'Ficha · ' + describe_report_ref(card),
        'Respuesta A · ' + describe_report_ref(details['variants']['left']),
        'Respuesta B · ' + describe_report_ref(details['variants']['right']),
    ])
    for example in details['examples']:
        lines.extend(('', 'Fuente · ' + describe_report_ref(example['source']), example['excerpt']))
    return '\n'.join(lines)


def archive_owner_style_review(archive, card_id, request_id):
    review = read_owner_style_review(archive, card_id, request_id)
    if review.get('archive_uri'):
        return {'ok': True, 'uri': review['archive_uri']}
    result = file_document(
        'Juicio de estilo · ' + review['card_title'],
        review_report(review['receipt']['details'], review['receipt']['result']), review['ref']['uri'],
        'Archive an owner style judgment with its source receipt.',
    )
    if not result.get('ok'):
        return result
    with archive.connect() as db:
        db.execute("""
            INSERT OR IGNORE INTO style_review_reports(card_id, request_id, uri)
            SELECT card_id, request_id, ? FROM card_comparisons
            WHERE card_id=? AND request_id=? AND operation='review_style_pair'
        """, (result['uri'], card_id, request_id))
        saved = db.execute("""
            SELECT uri FROM style_review_reports WHERE card_id=? AND request_id=?
        """, (card_id, request_id)).fetchone()
    return {'ok': True, 'uri': saved['uri'] if saved else result['uri']}


def archive_external_style_judgment(archive, card_id, request_id):
    operation = 'compare_style_pair'
    with archive.connect() as db:
        row = outgoing_comparison(db, card_id, request_id, operation)
    if row['archive_uri']:
        return {'ok': True, 'uri': row['archive_uri']}
    judgment = read_style_judgment(archive, card_id, request_id)
    envelope = json.loads(row['envelope'])
    receipt_id = comparison_id(card_id, operation, '', request_id)
    receipt_ref = reference('comparison', receipt_id, revision(json.loads(row['receipt'])))
    result = file_document(
        'Juicio externo de estilo · ' + row['title'],
        review_report({**envelope['payload'], **judgment}, envelope['origin'], judgment['ref']),
        receipt_ref['uri'],
        'Archive an external style judgment with its source receipt.',
    )
    if not result.get('ok'):
        return result
    return remember_comparison_report(archive, card_id, request_id, result['uri'])
