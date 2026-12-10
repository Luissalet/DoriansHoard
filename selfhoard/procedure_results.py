"""Review the stored results of procedure evaluations on a card."""

from typing import Literal

from .card_comparisons import CardDeliveryQuery, canonical, outgoing_comparison, outgoing_delivery, read_procedure_evaluation, reference, revision
from .hoard_link import fam_open, family
from .models import StrictModel
from .store import DomainError


class EvaluationNameInput(StrictModel):
    name: str


def set_evaluation_name(archive, card_id, request_id, name):
    name = name.strip()
    with archive.connect() as db:
        outgoing_comparison(db, card_id, request_id, 'evaluate_procedure_pair')
        if name:
            db.execute("""
                INSERT INTO evaluation_names(request_id, name) VALUES (?, ?)
                ON CONFLICT(request_id) DO UPDATE SET name=excluded.name
            """, (request_id, name))
        else:
            db.execute('DELETE FROM evaluation_names WHERE request_id=?', (request_id,))
    return {'evaluation_name': name}


class ProcedureProgressQuery(CardDeliveryQuery):
    previous_request_id: str | None = None


EvaluationFileRole = Literal['input', 'expected', 'left_output', 'right_output']


class EvaluationFileQuery(CardDeliveryQuery):
    case_key: str
    file_role: EvaluationFileRole


def read_evaluation_file_preview(archive, card_id, request_id, case_key, file_role):
    delivery = read_procedure_evaluation(archive, card_id, request_id)
    cases = delivery.get('evaluation', {}).get('cases', [])
    ref = next((case.get(file_role) for case in cases if case['key'] == case_key), None)
    if not ref:
        raise DomainError('not_found', 404)
    address = fam_open.parse(ref['uri'])
    if not address or (address['app'], address['kind']) != ('atlas', 'file'):
        return {'state': 'unavailable', 'ref': ref}

    answer = family.call('atlas', 'atlas_file_preview', {
        'file_id': address['id'], 'revision': ref['revision'],
    }, timeout=8)
    result = answer.get('result')
    if not answer.get('ok') or not isinstance(result, dict):
        raise DomainError('evaluation_preview_unavailable', 502)
    if result.get('state') not in ('ready', 'partial') or not isinstance(result.get('text'), str):
        return {'state': 'unavailable', 'ref': ref}
    return {
        'state': 'ready', 'ref': ref, 'text': result['text'],
        'truncated': result.get('state') == 'partial' or bool(result.get('truncated')),
    }


def case_identity(case):
    return canonical([case['key'], case['input'], case['expected']])


def outcome(case):
    return {side: case[side + '_pass'] for side in ('left', 'right')}


def outcome_changes(before, after):
    changes = {}
    for side in ('left', 'right'):
        previous, current = before[side], after[side]
        if previous == current:
            continue
        if previous is None:
            changes[side] = 'reported'
        elif current is None:
            changes[side] = 'unreported'
        else:
            changes[side] = 'improved' if current else 'regressed'
    return changes


def read_procedure_progress(archive, card_id, request_id, previous_request_id=None):
    current = read_procedure_evaluation(archive, card_id, request_id)
    if 'evaluation' not in current:
        raise DomainError('evaluation_pending', 422)
    current_cases = current['evaluation']['cases']
    current_by_identity = [(case_identity(case), case) for case in current_cases]
    configuration = current['configuration']
    with archive.connect() as db:
        rows = db.execute("""
            SELECT d.*, NULL AS archive_uri, n.name AS evaluation_name, r.uri AS progress_archive_uri FROM outgoing_comparisons d
            LEFT JOIN procedure_progress_reports r ON r.request_id=? AND r.previous_request_id=d.request_id
            LEFT JOIN evaluation_names n ON n.request_id=d.request_id
            WHERE d.card_id=? AND d.operation='evaluate_procedure_pair'
              AND d.rowid < (SELECT rowid FROM outgoing_comparisons WHERE request_id=?)
              AND json_extract(d.receipt, '$.status')='done'
            ORDER BY d.rowid DESC
        """, (request_id, card_id, request_id)).fetchall()

    matches = []
    baseline = None
    cases = []
    for row in rows:
        other = outgoing_delivery(row)
        if (other['variants'] != current['variants'] or other['configuration']['project'] != configuration['project']
                or other['configuration']['success'] != configuration['success']):
            continue
        earlier_cases = {case_identity(case): case for case in other['evaluation']['cases']}
        shared = [(case, earlier_cases[key]) for key, case in current_by_identity if key in earlier_cases]
        if not shared:
            continue
        earlier_ref = reference('comparison', other['id'], revision(other['receipt']))
        match = {'id': other['id'], 'request_id': row['request_id'], 'ref': earlier_ref, 'common_cases': len(shared)}
        if other.get('evaluation_name'):
            match['evaluation_name'] = other['evaluation_name']
        if row['progress_archive_uri']:
            match['archive_uri'] = row['progress_archive_uri']
        matches.append(match)
        if (previous_request_id is None and baseline is None) or row['request_id'] == previous_request_id:
            baseline = match
            cases = [
                {
                    'key': now['key'], 'before': outcome(before), 'after': outcome(now),
                    'before_ref': {**earlier_ref, 'locator': 'case:' + now['key']}, 'after_ref': now['ref'],
                }
                for now, before in shared
            ]
    if previous_request_id is not None and baseline is None:
        raise DomainError('not_found', 404)
    counts = dict.fromkeys(('improved', 'regressed', 'reported', 'unreported'), 0)
    for case in cases:
        case['changes'] = outcome_changes(case['before'], case['after'])
        for change in set(case['changes'].values()):
            counts[change] += 1
    return {
        'id': current['id'], 'total_cases': len(current_cases), 'matches': matches, 'baseline': baseline,
        'ref': {**current['ref'], 'locator': 'against:' + baseline['request_id']} if baseline else None,
        'cases': cases, 'changed_cases': sum(bool(case['changes']) for case in cases), 'change_counts': counts,
    }
