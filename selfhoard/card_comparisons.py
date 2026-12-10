"""Comparison material and family deliveries for reflection cards."""

from hashlib import sha256
import json
from typing import Literal
from urllib.parse import quote, unquote

from pydantic import ValidationError

from .hoard_link import fam_open, family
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


class Judgment(StrictModel):
    chosen: Literal['left', 'right', 'tie']
    reason: str


class Attachment(Judgment):
    card: Ref
    comparison: Asset


class AttachRequest(Envelope):
    payload: Attachment


class DeliveryQuery(StrictModel):
    request_id: str


class ComparisonInputQuery(DeliveryQuery):
    ref: Ref


class CardDeliveryQuery(DeliveryQuery):
    card_id: str


class StyleContrastQuery(CardDeliveryQuery):
    external_request_id: str | None = None


class ComparisonFileSearch(StrictModel):
    project_uri: str
    query: str = ''
    offset: int = 0


class ComparisonFileSelection(StrictModel):
    uri: str


class StyleInput(StrictModel):
    project: Ref
    left_id: str
    right_id: str
    prompt: str


class OwnerStyleInput(Judgment):
    left_id: str
    right_id: str
    prompt: str = ''


class Pair(StrictModel):
    left: Ref
    right: Ref


class ProcedureCase(StrictModel):
    key: str
    input: Ref
    expected: Ref


class ProcedureCheck(StrictModel):
    key: str
    field: str
    op: Literal['eq', 'contains', 'gte']
    expected: str | int | float | bool | None


class ProcedureInput(StrictModel):
    project: Ref
    cases: list[ProcedureCase]
    variants: Pair
    success: list[ProcedureCheck]
    draft_id: str | None = None


DESTINATIONS = {'compare_style_pair': 'hyde', 'evaluate_procedure_pair': 'pygmalion'}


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


def reply_ref(turn_id, question, answer):
    return reference('turn', turn_id, revision([question, answer]))


def outgoing_delivery(row):
    envelope = json.loads(row['envelope'])
    payload = envelope['payload']
    receipt = json.loads(row['receipt'])
    keys = ('prompt',) if row['operation'] == 'compare_style_pair' else ('cases', 'success')
    delivery = {
        'id': comparison_id(row['card_id'], row['operation'], '', row['request_id']),
        'operation': row['operation'], 'receipt': receipt, 'variants': payload['variants'],
        'configuration': {'project': envelope['project'], **{key: payload[key] for key in keys}},
    }
    if row['operation'] == 'evaluate_procedure_pair' and receipt['status'] == 'done':
        delivery['evaluation'] = evaluation_summary(payload['cases'], receipt.get('details'))
    if row['archive_uri']:
        delivery['archive_uri'] = row['archive_uri']
    if row['evaluation_name']:
        delivery['evaluation_name'] = row['evaluation_name']
    return delivery


def evaluation_summary(sent_cases, details):
    results = details.get('cases') if isinstance(details, dict) else []
    by_key = {}
    if isinstance(results, list):
        by_key = {row['key']: row for row in results if isinstance(row, dict) and isinstance(row.get('key'), str)}
    cases = []
    for case in sent_cases:
        received = by_key.get(case['key'], {})
        row = dict(case)
        for side in ('left', 'right'):
            passed = received.get(side + '_pass')
            row[side + '_pass'] = passed if isinstance(passed, bool) else None
            row[side + '_output'] = received.get(side + '_output')
        cases.append(row)
    return {
        'cases': cases,
        'left_passes': sum(case['left_pass'] is True for case in cases),
        'right_passes': sum(case['right_pass'] is True for case in cases),
        'unreported': sum(case['left_pass'] is None or case['right_pass'] is None for case in cases),
    }


def outgoing_comparison(db, card_id, request_id, operation):
    row = db.execute("""
        SELECT d.*, json_extract(c.payload, '$.title') AS title, r.uri AS archive_uri, n.name AS evaluation_name
        FROM outgoing_comparisons d JOIN cards c ON c.id=d.card_id
        LEFT JOIN comparison_reports r ON r.request_id=d.request_id
        LEFT JOIN evaluation_names n ON n.request_id=d.request_id
        WHERE d.card_id=? AND d.request_id=? AND d.operation=?
    """, (card_id, request_id, operation)).fetchone()
    if not row:
        raise DomainError('not_found', 404)
    return row


def remember_comparison_report(archive, card_id, request_id, uri):
    with archive.connect() as db:
        db.execute("""
            INSERT OR IGNORE INTO comparison_reports(request_id, uri)
            SELECT request_id, ? FROM outgoing_comparisons WHERE card_id=? AND request_id=?
        """, (uri, card_id, request_id))
        saved = db.execute('SELECT uri FROM comparison_reports WHERE request_id=?', (request_id,)).fetchone()
    return {'ok': True, 'uri': saved['uri'] if saved else uri}


def read_procedure_evaluation(archive, card_id, request_id):
    with archive.connect() as db:
        row = outgoing_comparison(db, card_id, request_id, 'evaluate_procedure_pair')
    delivery = outgoing_delivery(row)
    ref = reference('comparison', delivery['id'], revision(delivery['receipt']))
    if 'evaluation' in delivery:
        for case in delivery['evaluation']['cases']:
            case['ref'] = {**ref, 'locator': 'case:' + case['key']}
    return {
        **delivery,
        'card_title': row['title'],
        'ref': ref,
    }


def comparison_id(card_id, operation, origin, request_id):
    return card_id + '.' + revision([operation, origin, request_id])


def case_counts(envelope, receipt):
    sent = json.loads(envelope)['payload']['cases']
    summary = evaluation_summary(sent, receipt.get('details'))
    return {
        'cases': len(sent),
        'issues': sum(case['left_pass'] is not True or case['right_pass'] is not True for case in summary['cases']),
    }


def procedure_case_counts(archive, card_id, request_id, receipt):
    if receipt['status'] != 'done':
        return None
    with archive.connect() as db:
        row = db.execute("""
            SELECT envelope FROM outgoing_comparisons
            WHERE card_id=? AND request_id=? AND operation='evaluate_procedure_pair'
        """, (card_id, request_id)).fetchone()
    return case_counts(row['envelope'], receipt) if row else None


def list_comparison_deliveries(archive):
    with archive.connect() as db:
        rows = db.execute("""
            SELECT d.*, json_extract(c.payload, '$.title') AS title, n.name AS evaluation_name, filed.uri AS evaluation_archive_uri
            FROM (
                SELECT card_id, operation, origin, request_id, receipt, NULL AS envelope, rowid AS sequence FROM card_comparisons
                UNION ALL
                SELECT card_id, operation, '', request_id, receipt, envelope, rowid FROM outgoing_comparisons
            ) d JOIN cards c ON c.id=d.card_id
            LEFT JOIN evaluation_names n ON d.operation='evaluate_procedure_pair' AND n.request_id=d.request_id
            LEFT JOIN comparison_reports filed ON d.operation='evaluate_procedure_pair' AND filed.request_id=d.request_id
            ORDER BY CASE json_extract(d.receipt, '$.status') WHEN 'pending' THEN 0 WHEN 'failed' THEN 1 ELSE 2 END,
                     c.created_at DESC, d.sequence DESC, d.operation, d.request_id
        """).fetchall()
        reports = {}
        for report in db.execute("""
            SELECT r.request_id, r.previous_request_id, r.uri, n.name AS previous_name
            FROM procedure_progress_reports r
            JOIN outgoing_comparisons previous ON previous.request_id=r.previous_request_id
            LEFT JOIN evaluation_names n ON n.request_id=r.previous_request_id
            ORDER BY previous.rowid DESC
        """):
            reports.setdefault(report['request_id'], []).append(report)
    deliveries = []
    for row in rows:
        receipt = json.loads(row['receipt'])
        delivery_id = comparison_id(row['card_id'], row['operation'], row['origin'], row['request_id'])
        destination = receipt.get('result')
        if row['operation'] == 'attach_style_comparison':
            destination = receipt['details']['comparison']['file']
        elif row['operation'] == 'review_style_pair':
            destination = None
        item = {
            'id': delivery_id,
            'ref': reference('comparison', delivery_id, revision(receipt)),
            'card_id': row['card_id'],
            'card_title': row['title'],
            'operation': row['operation'],
            'destination': destination,
            'receipt': {key: receipt[key] for key in ('request_id', 'status', 'result', 'retryable') if key in receipt},
        }
        if row['operation'] == 'evaluate_procedure_pair':
            if row['evaluation_name']:
                item['evaluation_name'] = row['evaluation_name']
            item['case_keys'] = [case['key'] for case in json.loads(row['envelope'])['payload']['cases']]
            if receipt['status'] == 'done':
                item['case_counts'] = case_counts(row['envelope'], receipt)
                if row['evaluation_archive_uri']:
                    item['archive_uri'] = row['evaluation_archive_uri']
                if archived := reports.get(row['request_id']):
                    item['archived_contrasts'] = [
                        {'previous_request_id': report['previous_request_id'], 'archive_uri': report['uri'],
                         'ref': {**item['ref'], 'locator': 'against:' + report['previous_request_id']},
                         **({'previous_name': report['previous_name']} if report['previous_name'] else {})}
                        for report in archived
                    ]
        deliveries.append(item)
    link_style_receipts(deliveries)
    return {'deliveries': deliveries}


def link_style_receipts(deliveries, card_id=None):
    outgoing, incoming = 'compare_style_pair', 'attach_style_comparison'
    groups = {}
    for delivery in deliveries:
        operation = delivery['operation']
        receipt = delivery['receipt']
        if operation not in (outgoing, incoming) or receipt['status'] != 'done':
            continue
        file = delivery.get('destination')
        if file is None:
            file = receipt['details']['comparison']['file'] if operation == incoming else receipt.get('result')
        if file:
            group = groups.setdefault((card_id or delivery['card_id'], canonical(file)), {outgoing: [], incoming: []})
            group[operation].append(delivery)

    for group in groups.values():
        for operation, other in ((outgoing, incoming), (incoming, outgoing)):
            if not group[other]:
                continue
            links = [
                {'id': item['id'], 'ref': item.get('ref') or reference('comparison', item['id'], revision(item['receipt']))}
                for item in group[other]
            ]
            for delivery in group[operation]:
                delivery['related_receipts'] = links


def stored_delivery(row, card_id):
    receipt = json.loads(row['receipt'])
    result = {
        'id': comparison_id(card_id, row['operation'], row['origin'], row['request_id']),
        'operation': row['operation'],
        'receipt': receipt,
    }
    if row['operation'] == 'review_style_pair':
        result['variants'] = receipt['details']['variants']
    if row['archive_uri']:
        result['archive_uri'] = row['archive_uri']
    return result


def material(archive, card_id):
    with archive.connect() as db:
        row = card_row(db, card_id)
        deliveries = [
            stored_delivery(entry, card_id)
            for entry in db.execute("""
                SELECT d.operation, d.origin, d.request_id, d.receipt, r.uri AS archive_uri
                FROM card_comparisons d LEFT JOIN style_review_reports r
                  ON d.operation='review_style_pair' AND r.card_id=d.card_id AND r.request_id=d.request_id
                WHERE d.card_id=? ORDER BY d.rowid DESC
            """, (card_id,))
        ]
        deliveries.extend(
            outgoing_delivery(entry)
            for entry in db.execute("""
                SELECT d.*, r.uri AS archive_uri, n.name AS evaluation_name
                FROM outgoing_comparisons d LEFT JOIN comparison_reports r ON r.request_id=d.request_id
                LEFT JOIN evaluation_names n ON n.request_id=d.request_id
                WHERE d.card_id=? ORDER BY d.rowid DESC
            """, (card_id,))
        )
        link_style_receipts(deliveries, card_id)
        for delivery in deliveries:
            if delivery['operation'] == 'compare_style_pair':
                delivery['attached'] = bool(delivery.get('related_receipts'))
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
                'ref': reply_ref(turn['id'], payload['question'], answer),
                'question': payload['question'],
                'text': answer['text'],
                'direct': any(item['id'] == card_id for item in cited),
            })
    return {'card': card_ref(row), 'examples': [{'source': source, 'excerpt': text} for text in excerpts],
            'replies': replies, 'deliveries': deliveries}


def sent_references(envelope):
    payload = envelope['payload']
    refs = [envelope['origin'], *payload['variants'].values()]
    refs.extend(item['source'] for item in payload.get('examples', []))
    for item in payload.get('cases', []):
        refs.extend((item['input'], item['expected']))
    return refs


def comparison_references(db, request_id):
    row = db.execute('SELECT envelope FROM outgoing_comparisons WHERE request_id=?', (request_id,)).fetchone()
    if row:
        return sent_references(json.loads(row['envelope']))
    row = db.execute("""
        SELECT receipt FROM card_comparisons WHERE request_id=? AND operation='review_style_pair'
    """, (request_id,)).fetchone()
    if not row:
        return []
    receipt = json.loads(row['receipt'])
    return sent_references({'origin': receipt['result'], 'payload': receipt['details']})


def read_comparison_input(archive, data):
    ref = data.ref.model_dump(exclude_none=True)
    address = fam_open.parse(data.ref.uri)
    if not address or address['app'] != 'dorian':
        raise DomainError('not_found', 404)
    with archive.connect() as db:
        if ref not in comparison_references(db, data.request_id):
            raise DomainError('not_found', 404)
        return read_local_comparison_input(archive, db, address, ref)


def read_local_comparison_input(archive, db, address, ref):
    kind, object_id = address['kind'], address['id']
    if kind == 'source':
        source = archive.get(db, 'sources', object_id)
        version = source['digest']
        item = {key: source[key] for key in ('title', 'text', 'author')}
        item['attribution'] = source['kind']
    elif kind == 'turn':
        turn = db.execute("""
            SELECT t.response, p.payload FROM turns t JOIN packets p ON p.id=t.packet_id WHERE t.id=?
        """, (object_id,)).fetchone()
        if not turn:
            raise DomainError('revision_unavailable', 404)
        answer = json.loads(turn['response'])
        question = json.loads(turn['payload'])['question']
        version = reply_ref(object_id, question, answer)['revision']
        item = {'question': question, 'text': answer['text'], 'uncertainty': answer.get('uncertainty', '')}
    elif kind == 'card':
        card = card_row(db, object_id)
        version = card_ref(card)['revision']
        payload = json.loads(card['payload'])
        item = {key: payload[key] for key in ('title', 'text', 'author', 'attribution')}
    else:
        raise DomainError('not_found', 404)
    if version != ref['revision']:
        raise DomainError('revision_unavailable', 404)
    return {'ref': ref, 'kind': kind, **item}


def comparison_projects(archive, card_id, sphere):
    with archive.connect() as db:
        card_row(db, card_id)
        used = [
            json.loads(row['envelope'])['project']
            for row in db.execute('SELECT envelope FROM outgoing_comparisons WHERE card_id=? ORDER BY rowid DESC', (card_id,))
        ]
        used.extend(
            json.loads(row['receipt'])['details']['project']
            for row in db.execute("""
                SELECT receipt FROM card_comparisons WHERE card_id=? AND operation='attach_style_comparison' ORDER BY rowid DESC
            """, (card_id,))
        )
    saved = {}
    for project in used:
        saved.setdefault(project['uri'], project['revision'])

    answer = family.call('atlas', 'atlas_projects', {'sphere': sphere}, timeout=5)
    result = answer.get('result')
    if not answer.get('ok') or not isinstance(result, dict) or not isinstance(result.get('projects'), list):
        return {'projects': [], 'unavailable': True}
    projects = []
    for row in result['projects']:
        if not isinstance(row, dict) or not row.get('id') or not row.get('name'):
            continue
        uri = 'hoard://atlas/project/' + quote(str(row['id']), safe='')
        native_revision = row.get('revision')
        previous_revision = saved.get(uri, '')
        projects.append({
            'name': row['name'],
            'ref': {'uri': uri, 'revision': str(native_revision or previous_revision)},
            'remembered': bool(previous_revision and not native_revision),
        })
    return {'projects': projects}


def comparison_files(data):
    project = fam_open.parse(data.project_uri)
    if not project or (project['app'], project['kind']) != ('atlas', 'project') or not project['id']:
        raise DomainError('comparison_project_unavailable', 422)
    answer = family.call('atlas', 'atlas_files_search', {
        'project_id': project['id'], 'query': data.query.strip(), 'availability': 'present',
        'limit': 12, 'offset': data.offset,
    }, timeout=8)
    result = answer.get('result')
    if not answer.get('ok') or not isinstance(result, dict) or not isinstance(result.get('files'), list):
        raise DomainError('comparison_files_unavailable', 502)
    files = result['files']
    return {'files': [
        {'uri': file['uri'], 'title': file['title']}
        for file in files if isinstance(file, dict) and file.get('uri') and file.get('title')
    ], 'next_offset': data.offset + len(files) if files and result.get('has_more') else None}


def atlas_file(uri):
    address = fam_open.parse(uri)
    if not address or (address['app'], address['kind']) != ('atlas', 'file') or not address['id']:
        raise DomainError('comparison_asset_unavailable', 422)
    answer = family.call('atlas', 'atlas_file_resolve', {'file_id': address['id']}, timeout=8)
    result = answer.get('result')
    file = result.get('file') if isinstance(result, dict) else None
    if not answer.get('ok') or not isinstance(file, dict) or file.get('uri') != uri or not file.get('exists'):
        raise DomainError('comparison_asset_unavailable', 422)
    return file


def comparison_file(data):
    file = atlas_file(data.uri)
    if not file.get('revision'):
        raise DomainError('comparison_revision_unavailable', 409)
    return {'uri': file['uri'], 'revision': file['revision']}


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


def attachment_for(db, card_id, ref):
    rows = db.execute("""
        SELECT receipt FROM card_comparisons WHERE card_id=? AND operation='attach_style_comparison'
    """, (card_id,))
    for row in rows:
        receipt = json.loads(row['receipt'])
        if receipt['details']['comparison']['file'] == ref:
            return receipt
    return None


def attach(archive, data, reuse_asset=False):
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
        if reuse_asset:
            existing = attachment_for(db, card_id, details['comparison']['file'])
            if existing:
                return existing
        details.update(origin=data.origin.model_dump(exclude_none=True),
                       project=data.project.model_dump(exclude_none=True))
        receipt = {'status': 'done', 'request_id': request_id, 'result': result,
                   'outputs': [details['comparison']['file']], 'details': details}
        save_delivery(db, card_id, operation, origin, request_id, fingerprint, receipt)
        return receipt


def atlas_comparison_asset(ref, details):
    address = fam_open.parse(ref.uri)
    if not address or (address['app'], address['kind']) != ('atlas', 'file') or not address['id']:
        raise DomainError('comparison_asset_unavailable', 422)
    if details.get('comparison'):
        try:
            asset = Asset.model_validate(details['comparison'])
        except ValidationError:
            pass
        else:
            if asset.file == ref:
                return asset
    file = atlas_file(ref.uri)
    if file.get('revision') != ref.revision or not ref.revision.startswith('sha256:') or file.get('size') is None:
        raise DomainError('comparison_revision_unavailable', 409)
    return Asset(file=ref, mime='application/json', sha256=ref.revision.removeprefix('sha256:'), size_bytes=file['size'])


def atlas_judgment(asset):
    address = fam_open.parse(asset.file.uri)
    if not address or (address['app'], address['kind']) != ('atlas', 'file'):
        raise DomainError('comparison_asset_unavailable', 422)
    answer = family.call('atlas', 'atlas_file_preview', {'file_id': address['id']}, timeout=8)
    result = answer.get('result')
    if not answer.get('ok') or not isinstance(result, dict) or result.get('state') != 'ready' or result.get('truncated'):
        raise DomainError('comparison_judgment_unavailable', 422)
    text = result.get('text')
    if not isinstance(text, str):
        raise DomainError('comparison_judgment_unavailable', 422)
    data = text.encode()
    if len(data) != asset.size_bytes or sha256(data).hexdigest() != asset.sha256:
        raise DomainError('comparison_revision_unavailable', 409)
    try:
        record = json.loads(text)
    except ValueError:
        raise DomainError('comparison_judgment_unavailable', 422) from None
    if not isinstance(record, dict):
        raise DomainError('comparison_judgment_unavailable', 422)
    return record


def read_attached_style_pair(archive, card_id, request_id):
    with archive.connect() as db:
        row = db.execute("""
            SELECT receipt FROM card_comparisons
            WHERE card_id=? AND request_id=? AND operation='attach_style_comparison'
        """, (card_id, request_id)).fetchone()
    if not row:
        raise DomainError('not_found', 404)
    asset = Asset.model_validate(json.loads(row['receipt'])['details']['comparison'])
    judgment = atlas_judgment(asset)
    try:
        variants = Pair.model_validate(judgment.get('variants')).model_dump(exclude_none=True)
    except ValidationError:
        raise DomainError('comparison_pair_unavailable', 422) from None

    inputs = {}
    with archive.connect() as db:
        for side, ref in variants.items():
            address = fam_open.parse(ref['uri'])
            if address and address['app'] == 'dorian':
                try:
                    inputs[side] = read_local_comparison_input(archive, db, address, ref)
                except DomainError:
                    inputs[side] = None
    return {'variants': variants, 'inputs': inputs}


def saved_style_result(db, card_id, request_id):
    row = db.execute("""
        SELECT envelope, receipt FROM outgoing_comparisons
        WHERE card_id=? AND request_id=? AND operation='compare_style_pair'
    """, (card_id, request_id)).fetchone()
    if not row:
        raise DomainError('not_found', 404)
    receipt = json.loads(row['receipt'])
    if receipt['status'] != 'done':
        raise DomainError('comparison_judgment_unavailable', 422)
    try:
        ref = Ref.model_validate(receipt.get('result'))
    except ValidationError:
        raise DomainError('comparison_asset_unavailable', 422) from None
    details = receipt.get('details')
    return ref, details if isinstance(details, dict) else {}, json.loads(row['envelope'])


def style_choice(data, sent_variants):
    try:
        if data.get('variants'):
            variants = Pair.model_validate(data['variants']).model_dump(exclude_none=True)
            if variants != sent_variants:
                raise DomainError('comparison_pair_mismatch', 409)
        return Judgment(chosen=data.get('chosen'), reason=data.get('reason')).model_dump()
    except ValidationError:
        raise DomainError('comparison_judgment_unavailable', 422) from None


def read_style_judgment(archive, card_id, request_id):
    with archive.connect() as db:
        ref, details, envelope = saved_style_result(db, card_id, request_id)
        existing = attachment_for(db, card_id, ref.model_dump(exclude_none=True))
    if existing:
        details = existing['details']
    if not details.get('chosen') or not isinstance(details.get('reason'), str):
        details = atlas_judgment(atlas_comparison_asset(ref, details))
    return {'ref': ref.model_dump(exclude_none=True), **style_choice(details, envelope['payload']['variants'])}


def attach_style_result(archive, card_id, request_id):
    with archive.connect() as db:
        ref, details, envelope = saved_style_result(db, card_id, request_id)
        existing = attachment_for(db, card_id, ref.model_dump(exclude_none=True))
        if existing:
            return existing
    asset = atlas_comparison_asset(ref, details)
    judgment = details if details.get('chosen') and isinstance(details.get('reason'), str) else atlas_judgment(asset)
    choice = style_choice(judgment, envelope['payload']['variants'])
    request = AttachRequest(
        v=1, request_id=revision(['attach-style', card_id, ref.model_dump(exclude_none=True)]),
        flow_id=envelope['flow_id'], origin=ref, scope=envelope['scope'], project=envelope['project'],
        payload=Attachment(card=envelope['origin'], comparison=asset, **choice),
    )
    attached = attach(archive, request, reuse_asset=True)
    if attached['status'] == 'failed':
        raise DomainError(attached['code'], 409)
    return attached


def delivery_get(archive, request_id):
    with archive.connect() as db:
        row = db.execute("""
            SELECT receipt FROM card_comparisons
            WHERE operation='attach_style_comparison' AND request_id=? ORDER BY rowid DESC LIMIT 1
        """, (request_id,)).fetchone()
    return json.loads(row['receipt']) if row else {'status': 'missing', 'request_id': request_id}


def style_payload(prepared, data):
    replies = {item['id']: item['ref'] for item in prepared['replies']}
    if data.left_id == data.right_id or not {data.left_id, data.right_id} <= replies.keys():
        raise DomainError('comparison_replies_missing', 422)
    return {
        'prompt': data.prompt,
        'examples': prepared['examples'],
        'variants': {'left': replies[data.left_id], 'right': replies[data.right_id]},
    }


def save_owner_style_review(archive, card_id, data):
    prepared = material(archive, card_id)
    operation = 'review_style_pair'
    origin = prepared['card']
    details = {
        **style_payload(prepared, data),
        'chosen': data.chosen, 'reason': data.reason, 'attribution': 'owner',
    }
    request_id = revision([operation, origin, details])
    receipt = {'status': 'done', 'request_id': request_id, 'result': origin, 'details': details}
    with archive.connect() as db:
        save_delivery(db, card_id, operation, origin['uri'], request_id, request_id, receipt)
    return receipt


def read_owner_style_review(archive, card_id, request_id):
    with archive.connect() as db:
        row = db.execute("""
            SELECT d.*, json_extract(c.payload, '$.title') AS title, r.uri AS archive_uri
            FROM card_comparisons d JOIN cards c ON c.id=d.card_id
            LEFT JOIN style_review_reports r ON r.card_id=d.card_id AND r.request_id=d.request_id
            WHERE d.card_id=? AND d.request_id=? AND d.operation='review_style_pair'
        """, (card_id, request_id)).fetchone()
    if not row:
        raise DomainError('not_found', 404)
    delivery = stored_delivery(row, card_id)
    ref = reference('comparison', delivery['id'], revision(delivery['receipt']))
    return {**delivery, 'card_title': row['title'], 'ref': ref}


def read_style_contrast(archive, card_id, request_id, external_request_id=None):
    owner = read_owner_style_review(archive, card_id, request_id)
    details = owner['receipt']['details']
    pair = owner['variants']
    reversed_pair = {'left': pair['right'], 'right': pair['left']}
    with archive.connect() as db:
        rows = db.execute("""
            SELECT d.request_id, d.envelope, d.receipt, r.uri AS archive_uri FROM outgoing_comparisons d
            LEFT JOIN comparison_reports r ON r.request_id=d.request_id
            WHERE d.card_id=? AND d.operation='compare_style_pair' AND json_extract(d.receipt, '$.status')='done'
            ORDER BY d.rowid DESC
        """, (card_id,)).fetchall()

    matches = []
    for row in rows:
        payload = json.loads(row['envelope'])['payload']
        variants = payload['variants']
        if variants not in (pair, reversed_pair):
            continue
        receipt_id = comparison_id(card_id, 'compare_style_pair', '', row['request_id'])
        match = {
            'id': receipt_id, 'request_id': row['request_id'], 'prompt': payload['prompt'],
            'ref': reference('comparison', receipt_id, revision(json.loads(row['receipt']))),
            'reversed': variants == reversed_pair,
        }
        if row['archive_uri']:
            match['archive_uri'] = row['archive_uri']
        matches.append(match)

    result = {'owner': {key: details[key] for key in ('chosen', 'reason', 'prompt')}, 'matches': matches}
    if external_request_id is not None:
        selected = next((match for match in matches if match['request_id'] == external_request_id), None)
        if selected is None:
            raise DomainError('not_found', 404)
    elif matches:
        selected = matches[0]
    else:
        return result

    try:
        judgment = read_style_judgment(archive, card_id, selected['request_id'])
    except DomainError as exc:
        return {**result, 'external': {**selected, 'error': exc.code}}

    chosen = judgment['chosen']
    if selected['reversed']:
        chosen = {'left': 'right', 'right': 'left', 'tie': 'tie'}[chosen]
    return {
        **result,
        'external': {**selected, 'chosen': chosen, 'reason': judgment['reason']},
        'agreement': chosen == details['chosen'],
    }


def send_style(archive, card_id, data, sphere):
    prepared = material(archive, card_id)
    return send(archive, card_id, prepared['card'], data.project, sphere, 'compare_style_pair', style_payload(prepared, data))


def send_procedures(archive, card_id, data, sphere):
    with archive.connect() as db:
        origin = card_ref(card_row(db, card_id))
    payload = data.model_dump(exclude={'project', 'draft_id'}, exclude_none=True)
    for check, values in zip(data.success, payload['success']):
        values['expected'] = check.expected
    return send(archive, card_id, origin, data.project, sphere, 'evaluate_procedure_pair', payload, draft_id=data.draft_id)


def send(archive, card_id, origin, project, sphere, operation, payload, draft_id=None):
    scope = {'sphere': sphere, 'project': unquote(project.uri.rsplit('/', 1)[-1])}
    envelope = {'v': 1, 'origin': origin, 'scope': scope,
                'project': project.model_dump(exclude_none=True), 'payload': payload}
    identity = [operation, envelope]
    if draft_id:
        identity.append(draft_id)
    request_id = revision(identity)
    envelope.update(request_id=request_id, flow_id=request_id)
    pending = {'status': 'pending', 'request_id': request_id}
    with archive.connect() as db:
        created = db.execute("""
            INSERT OR IGNORE INTO outgoing_comparisons(card_id, operation, request_id, envelope, receipt)
            VALUES (?, ?, ?, ?, ?)
        """, (card_id, operation, request_id, canonical(envelope), canonical(pending))).rowcount
    return resume(archive, card_id, request_id, first=bool(created))


def resume(archive, card_id, request_id, first=False):
    with archive.connect() as db:
        row = db.execute("""
            SELECT operation, envelope, receipt FROM outgoing_comparisons WHERE card_id=? AND request_id=?
        """, (card_id, request_id)).fetchone()
        if not row:
            raise DomainError('not_found', 404)
        saved = json.loads(row['receipt'])
        if saved['status'] == 'done' or (saved['status'] == 'failed' and not saved.get('retryable')):
            return saved
    operation = row['operation']
    destination = DESTINATIONS[operation]
    reply = None
    if not first:
        answer = family.call(destination, 'family_delivery_get', {'request_id': request_id}, timeout=8)
        reply = destination_receipt(answer, request_id)
        if reply and reply['status'] == 'failed' and reply.get('retryable'):
            reply = None
    if reply is None:
        answer = family.call(destination, operation, json.loads(row['envelope']), timeout=12)
        reply = destination_receipt(answer, request_id)
    if reply is None:
        reply = failure(request_id, 'destination_unavailable', retryable=True)
    with archive.connect() as db:
        row = db.execute("""
            SELECT receipt FROM outgoing_comparisons WHERE card_id=? AND request_id=?
        """, (card_id, request_id)).fetchone()
        if not row:
            raise DomainError('not_found', 404)
        current = json.loads(row['receipt'])
        if current['status'] == 'done':
            return current
        db.execute('UPDATE outgoing_comparisons SET receipt=? WHERE request_id=?', (canonical(reply), request_id))
    return reply


def destination_receipt(answer, request_id):
    result = answer.get('result')
    if not answer.get('ok') or not isinstance(result, dict) or result.get('request_id') != request_id:
        return None
    status = result.get('status')
    if status == 'done' and isinstance(result.get('result'), dict) and result['result'].get('uri'):
        return result
    if status in ('pending', 'failed'):
        return result
    return None
