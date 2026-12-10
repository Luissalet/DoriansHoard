"""Archive completed procedure evaluations as linked family documents."""

import json
from .card_comparisons import read_procedure_evaluation, remember_comparison_report
from .family_sources import describe_report_ref, file_document
from .procedure_results import read_procedure_progress
from .store import DomainError


def outcome_label(passed):
    if passed is None:
        return 'sin resultado'
    return 'cumple' if passed else 'no cumple'


def report_text(delivery):
    evaluation = delivery['evaluation']
    cases = evaluation['cases']
    sent = delivery['configuration']
    lines = [
        'Evaluación original · ' + describe_report_ref(delivery['receipt']['result']),
        'Proyecto · ' + describe_report_ref(sent['project']),
        'Procedimiento A · ' + describe_report_ref(delivery['variants']['left']),
        'Procedimiento B · ' + describe_report_ref(delivery['variants']['right']),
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
            'Caso del recibo · ' + describe_report_ref(case['ref']),
            'Entrada · ' + describe_report_ref(case['input']),
            'Resultado esperado · ' + describe_report_ref(case['expected']),
        ])
        for side, label in (('left', 'A'), ('right', 'B')):
            output = case[side + '_output']
            if output:
                lines.append(f'Salida {label} · ' + describe_report_ref(output))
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
    return remember_comparison_report(archive, card_id, request_id, result['uri'])


def progress_report_text(current, previous, progress):
    sent = current['configuration']
    lines = [
        'Comparación de evaluaciones de procedimientos',
        'Abrir contraste · ' + describe_report_ref(progress['ref']),
        'Recibo anterior · ' + describe_report_ref(previous['ref']),
        'Recibo actual · ' + describe_report_ref(current['ref']),
        'Proyecto · ' + describe_report_ref(sent['project']),
        'Procedimiento A · ' + describe_report_ref(current['variants']['left']),
        'Procedimiento B · ' + describe_report_ref(current['variants']['right']),
    ]
    for label, delivery in (('Evaluación anterior', previous), ('Evaluación actual', current)):
        if delivery['receipt'].get('result'):
            lines.append(label + ' · ' + describe_report_ref(delivery['receipt']['result']))
    lines.extend(('', f"Casos comparables · {len(progress['cases'])} de {progress['total_cases']}",
                  f"Casos con cambios · {progress['changed_cases']}", '', 'Criterios'))
    for check in sent['success']:
        expected = json.dumps(check['expected'], ensure_ascii=False)
        lines.append(f"{check['key']} · {check['field']} {check['op']} {expected}")
    for case in progress['cases']:
        lines.extend(('', case['key']))
        for label, side in (('Antes', 'before'), ('Ahora', 'after')):
            values = case[side]
            lines.append(f"{label} · A {outcome_label(values['left'])} · B {outcome_label(values['right'])}")
            lines.append('Caso · ' + describe_report_ref(case[side + '_ref']))
    return '\n'.join(lines)


def archive_procedure_progress(archive, card_id, request_id, previous_request_id):
    progress = read_procedure_progress(archive, card_id, request_id, previous_request_id)
    if progress['baseline'].get('archive_uri'):
        return {'ok': True, 'uri': progress['baseline']['archive_uri']}

    current = read_procedure_evaluation(archive, card_id, request_id)
    previous = read_procedure_evaluation(archive, card_id, previous_request_id)
    result = file_document(
        'Comparación de evaluaciones · ' + current['card_title'],
        progress_report_text(current, previous, progress), current['ref']['uri'],
        'Archive a procedure evaluation comparison with the two receipts.',
    )
    if not result.get('ok'):
        return result
    with archive.connect() as db:
        db.execute("""
            INSERT OR IGNORE INTO procedure_progress_reports(request_id, previous_request_id, uri)
            SELECT d.request_id, earlier.request_id, ?
            FROM outgoing_comparisons d
            JOIN outgoing_comparisons earlier ON earlier.request_id=? AND earlier.card_id=d.card_id
            WHERE d.card_id=? AND d.request_id=?
        """, (result['uri'], previous_request_id, card_id, request_id))
        saved = db.execute("""
            SELECT uri FROM procedure_progress_reports WHERE request_id=? AND previous_request_id=?
        """, (request_id, previous_request_id)).fetchone()
    return {'ok': True, 'uri': saved['uri'] if saved else result['uri']}
