"""Archive completed procedure evaluations as linked family documents."""

import json
from urllib.parse import quote

from .card_comparisons import read_procedure_evaluation
from .family_sources import file_document
from .store import DomainError


def describe_ref(ref):
    uri = ref['uri']
    if ref.get('locator'):
        uri += '#' + quote(ref['locator'], safe=':')
    revision = ref.get('revision')
    return f'{uri} (revisión {revision})' if revision else uri


def outcome_label(passed):
    if passed is None:
        return 'sin resultado'
    return 'cumple' if passed else 'no cumple'


def report_text(delivery):
    evaluation = delivery['evaluation']
    cases = evaluation['cases']
    sent = delivery['configuration']
    lines = [
        'Evaluación original · ' + describe_ref(delivery['receipt']['result']),
        'Proyecto · ' + describe_ref(sent['project']),
        'Procedimiento A · ' + describe_ref(delivery['variants']['left']),
        'Procedimiento B · ' + describe_ref(delivery['variants']['right']),
        '',
        f"A cumple {evaluation['left_passes']} de {len(cases)}",
        f"B cumple {evaluation['right_passes']} de {len(cases)}",
        f"Casos sin resultado · {evaluation['unreported']}",
        '',
        'Criterios',
    ]
    for check in sent['success']:
        expected = json.dumps(check['expected'], ensure_ascii=False)
        lines.append(f"{check['key']} · {check['field']} {check['op']} {expected}")
    for case in cases:
        lines.extend([
            '',
            f"{case['key']} · A {outcome_label(case['left_pass'])} · B {outcome_label(case['right_pass'])}",
            'Caso del recibo · ' + describe_ref(case['ref']),
            'Entrada · ' + describe_ref(case['input']),
            'Resultado esperado · ' + describe_ref(case['expected']),
        ])
        for side, label in (('left', 'A'), ('right', 'B')):
            output = case[side + '_output']
            if output:
                lines.append(f'Salida {label} · ' + describe_ref(output))
    return '\n'.join(lines)


def archive_procedure_evaluation(archive, card_id, request_id):
    delivery = read_procedure_evaluation(archive, card_id, request_id)
    if 'evaluation' not in delivery:
        raise DomainError('evaluation_pending', 422)
    if delivery.get('archive_uri'):
        return {'ok': True, 'uri': delivery['archive_uri']}
    result = file_document(
        'Evaluación de procedimientos · ' + delivery['card_title'],
        report_text(delivery), delivery['ref']['uri'],
        'Archive a procedure evaluation with its source receipt.',
    )
    if not result.get('ok'):
        return result
    with archive.connect() as db:
        db.execute("""
            INSERT OR IGNORE INTO comparison_reports(request_id, uri)
            SELECT request_id, ? FROM outgoing_comparisons WHERE card_id=? AND request_id=?
        """, (result['uri'], card_id, request_id))
        saved = db.execute('SELECT uri FROM comparison_reports WHERE request_id=?', (request_id,)).fetchone()
    return {'ok': True, 'uri': saved['uri'] if saved else result['uri']}
