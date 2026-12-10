"""File an owner's style judgment with links to its evidence."""

from .card_comparisons import read_owner_style_review
from .family_sources import describe_report_ref, file_document


def review_report(review):
    details = review['receipt']['details']
    labels = {'left': 'Respuesta A', 'right': 'Respuesta B', 'tie': 'Empate'}
    lines = [
        'Valoración del propietario',
        'Elección · ' + labels[details['chosen']],
    ]
    if details['reason']:
        lines.append('Motivo · ' + details['reason'])
    lines.extend([
        '',
        'Ficha · ' + describe_report_ref(review['receipt']['result']),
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
        review_report(review), review['ref']['uri'],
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
