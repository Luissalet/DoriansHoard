"""Audience-bound, evidence-only excerpts from Dorian's reviewed archive."""
from hashlib import sha256
import json
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, model_validator

from .models import StrictModel
from .store import DomainError, normalized, now
from .style_proposals import authorized_spans, confidence, representative_examples, proposal_context, proposal_support

Audience = Literal['owner', 'third_party']
Origin = Literal['owner_text', 'owner_message', 'owner_microphone']
TraitKind = Literal['criterion', 'taste', 'decision']
StyleFeature = Literal['catchphrase', 'turn_of_phrase', 'vocabulary', 'rhythm', 'humor',
                       'register', 'address', 'storytelling', 'gesture']
StyleContext = Literal['general', 'casual', 'formal', 'technical', 'intimate']
Frequency = Literal['unknown', 'rare', 'sometimes', 'often']
Confidence = Literal['low', 'moderate', 'high']
AUDIENCE_SCOPES = {'owner': 'persona.owner.read', 'third_party': 'persona.third_party.read'}


class AudienceInput(StrictModel):
    audience: Audience


class MemoryQuery(AudienceInput):
    query: str = Field(min_length=1, max_length=500)


class Span(StrictModel):
    start: int = Field(ge=0, strict=True)
    end: int = Field(gt=0, strict=True)
    context: StyleContext = 'general'


class SourcePermission(StrictModel):
    origin: Origin
    owner_authored: Literal[True]
    spans: list[Span] = Field(min_length=1, max_length=50)


class Evidence(StrictModel):
    source_id: str
    card_id: str
    origin: Origin


class LiteralExample(StrictModel):
    source_id: str
    text: str = Field(min_length=1)


class Trait(StrictModel):
    id: str
    confidence: Confidence
    evidence: list[Evidence] = Field(min_length=1)


class PersonalTrait(Trait):
    kind: TraitKind
    text: str = Field(min_length=1)


class StyleTrait(Trait):
    kind: Literal['verbal_style']
    feature: StyleFeature
    context: StyleContext
    frequency: Frequency
    examples: list[LiteralExample] = Field(min_length=1, max_length=8)

    @model_validator(mode='after')
    def examples_have_evidence(self):
        if not {example.source_id for example in self.examples} <= {item.source_id for item in self.evidence}:
            raise ValueError('persona_example_without_evidence')
        return self


class Provenance(StrictModel):
    archive: Literal['personal', 'demo']
    producer: Literal['dorian']
    extractor: Literal['verified-excerpts-v1']


class PersonaDocument(StrictModel):
    model_config = ConfigDict(json_schema_extra={'allOf': [
        {'if': {'properties': {'audience': {'const': 'third_party'}}},
         'then': {'properties': {'disclose_digital_double': {'const': True}}},
         'else': {'properties': {'disclose_digital_double': {'const': False}}}},
        {'if': {'properties': {'status': {'const': 'disabled'}}},
         'then': {'properties': {'traits': {'maxItems': 0}}}},
    ]})
    schema_version: Literal[1]
    audience: Audience
    status: Literal['active', 'disabled']
    version: int = Field(ge=1)
    fingerprint: str = Field(pattern='^[a-f0-9]{64}$')
    disclose_digital_double: bool
    provenance: Provenance
    traits: list[Annotated[PersonalTrait | StyleTrait, Field(discriminator='kind')]]

    @model_validator(mode='after')
    def enforce_audience(self):
        if self.disclose_digital_double != (self.audience == 'third_party'):
            raise ValueError('persona_audience_disclosure_mismatch')
        if self.status == 'disabled' and self.traits:
            raise ValueError('disabled_persona_with_traits')
        return self


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def is_own_source(source):
    return source['kind'] == 'owner_statement' and source['author'] == 'owner'


def exact_excerpt(source, text):
    return bool(isinstance(text, str) and text.strip() and
                any(text in source['text'][start:end] for start, end, _ in authorized_spans(source)))


class PersonaSheet:
    """Store permission metadata and revisions, then derive the document on each read."""
    def __init__(self, store):
        self.store = store

    def install(self):
        with self.store.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS persona_source_permissions (
                    audience TEXT NOT NULL, source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
                    origin TEXT NOT NULL, source_digest TEXT NOT NULL, spans TEXT NOT NULL,
                    PRIMARY KEY(audience, source_id));
                CREATE TABLE IF NOT EXISTS persona_permission_events (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT, audience TEXT NOT NULL,
                    source_id TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS persona_style_proposals (
                    card_id TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
                    audience TEXT NOT NULL, signature TEXT NOT NULL, signal TEXT NOT NULL,
                    occurrences TEXT NOT NULL, UNIQUE(audience, signature));
                CREATE TABLE IF NOT EXISTS persona_sheet_versions (
                    audience TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, version INTEGER NOT NULL);
                CREATE TRIGGER IF NOT EXISTS persona_permission_revoked
                AFTER DELETE ON persona_source_permissions BEGIN
                    INSERT INTO persona_permission_events(audience,source_id,action,created_at)
                    VALUES (OLD.audience,OLD.source_id,'revoked',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
                END;
            """)

    def authorize(self, audience, source_id, permission):
        with self.store.connect() as db:
            source = self.store.get(db, 'sources', source_id)
            if not is_own_source(source):
                raise DomainError('persona_source_not_owned', 422)
            spans = sorted({(span.start, span.end, span.context) for span in permission.spans})
            if any(start >= end or end > len(source['text']) or not source['text'][start:end].strip()
                   for start, end, _ in spans):
                raise DomainError('invalid_persona_span', 422)
            encoded = canonical([(start, end) if context == 'general' else (start, end, context)
                                 for start, end, context in spans])
            previous = db.execute('''SELECT origin,source_digest,spans FROM persona_source_permissions
                WHERE audience=? AND source_id=?''', (audience, source_id)).fetchone()
            target = (permission.origin, source['digest'], encoded)
            if not previous or tuple(previous) != target:
                db.execute('''INSERT INTO persona_source_permissions VALUES (?,?,?,?,?)
                    ON CONFLICT(audience,source_id) DO UPDATE SET origin=excluded.origin,
                    source_digest=excluded.source_digest,spans=excluded.spans''', (audience, source_id, *target))
                db.execute('''INSERT INTO persona_permission_events(audience,source_id,action,created_at)
                    VALUES (?,?,?,?)''', (audience, source_id, 'replaced' if previous else 'authorized', now()))
        return {'source_id': source_id, 'audience': audience, 'authorized': True}

    def revoke(self, audience, source_id):
        with self.store.connect() as db:
            affected = db.execute('DELETE FROM persona_source_permissions WHERE audience=? AND source_id=?',
                                  (audience, source_id)).rowcount
        return {'source_id': source_id, 'audience': audience, 'revoked': bool(affected)}

    def permissions(self, audience):
        with self.store.connect() as db:
            current = [dict(row) for row in db.execute('''SELECT source_id,origin FROM persona_source_permissions
                WHERE audience=? ORDER BY source_id''', (audience,))]
            events = [dict(row) for row in db.execute('''SELECT source_id,action,created_at
                FROM persona_permission_events WHERE audience=? ORDER BY seq DESC LIMIT 100''', (audience,))]
        return {'audience': audience, 'sources': current, 'events': events}

    @staticmethod
    def enabled(db):
        row = db.execute('SELECT payload FROM persona WHERE id=1').fetchone()
        return bool(row and json.loads(row[0]).get('consent') is True)

    @staticmethod
    def sources(db, audience):
        rows = db.execute('''SELECT s.id,s.kind,s.author,s.text,p.origin,p.spans FROM sources s
            JOIN persona_source_permissions p ON p.source_id=s.id AND p.source_digest=s.digest
            WHERE p.audience=? AND s.kind='owner_statement' AND s.author='owner' ''', (audience,))
        return {row['id']: dict(row) | {'spans': json.loads(row['spans'])} for row in rows}

    @staticmethod
    def cards(db, audience, sources, claims):
        rows = db.execute('''SELECT c.id,c.source_id,c.payload,p.audience,p.signal,p.occurrences FROM cards c
            LEFT JOIN persona_style_proposals p ON p.card_id=c.id
            WHERE c.state='confirmed' AND (p.audience=? OR (p.card_id IS NULL AND EXISTS (
                SELECT 1 FROM persona_source_permissions permission WHERE permission.source_id=c.source_id
                AND permission.audience=?))) ORDER BY c.id''', (audience, audience))
        for row in rows:
            card = json.loads(row['payload'])
            if row['audience'] is not None:
                if row['audience'] == audience and (support := proposal_support(row, sources)):
                    yield card | {'id': row['id'], 'style_support': support, 'signal': row['signal']}
                continue
            source = sources.get(row['source_id'])
            if (source and card.get('attribution') == 'owner_statement' and card.get('author') == 'owner'
                and (audience == 'owner' or audience in card.get('audiences', []))
                and set(card.get('supporting_claims', [])) <= claims.keys()
                and exact_excerpt(source, card.get('text'))):
                yield card | {'id': row['id'], 'source_id': row['source_id']}

    def eligible_claims(self, db, sources, query=''):
        if not sources:
            return {}

        def allowed(row):
            source = sources.get(row['source_id'])
            return source is not None and row['text'] == row['quote'] and exact_excerpt(source, row['quote'])

        matches = self.store.search(query, include_all=not query, limit=None, allow_claim=allowed, db=db)['matches']
        return {row['id']: row for row in matches}

    def traits(self, db, audience, sources):
        claims = self.eligible_claims(db, sources)
        for card in self.cards(db, audience, sources, claims):
            if 'style_support' in card:
                support = card['style_support']
                expression = card['expression']
                evidence = [Evidence(source_id=source_id, card_id=card['id'], origin=sources[source_id]['origin'])
                            for source_id in sorted({item.source_id for item in support})]
                yield StyleTrait(id=card['id'], confidence=confidence(len(evidence), (item.context for item in support)),
                                 evidence=evidence,
                                 kind='verbal_style', feature=expression['feature'],
                                 context=proposal_context(card['signal'], support), frequency='unknown',
                                 examples=[LiteralExample(source_id=item.source_id, text=item.text)
                                           for item in representative_examples(support)])
                continue
            source_id = card['source_id']
            source = sources[source_id]
            evidence = [Evidence(source_id=source_id, card_id=card['id'], origin=source['origin'])]
            fields = dict(id=card['id'], confidence='moderate', evidence=evidence)
            if card['kind'] == 'criterion':
                yield PersonalTrait(**fields, kind=card.get('persona_trait') or 'criterion', text=card['text'])
            elif card['kind'] == 'voice' and (expression := card.get('expression')):
                examples = expression['exact_examples']
                if examples and all(exact_excerpt(source, example) and example in card['text'] for example in examples):
                    yield StyleTrait(id=card['id'], confidence='low', evidence=evidence, kind='verbal_style',
                                     feature=expression['feature'],
                                     context=expression.get('context', 'general'),
                                     frequency=expression['frequency'],
                                     examples=[LiteralExample(source_id=source_id, text=text) for text in examples])

    def read(self, archive, audience):
        with self.store.connect() as db:
            enabled = self.enabled(db)
            traits = list(self.traits(db, audience, self.sources(db, audience))) if enabled else []
            event_count = db.execute('SELECT count(*) FROM persona_permission_events WHERE audience=?',
                                     (audience,)).fetchone()[0]
            visible = {
                'schema_version': 1, 'audience': audience,
                'status': 'active' if enabled else 'disabled',
                'disclose_digital_double': audience == 'third_party',
                'provenance': Provenance(archive=archive, producer='dorian',
                                         extractor='verified-excerpts-v1').model_dump(),
                'traits': [trait.model_dump() for trait in traits],
            }
            fingerprint = sha256(canonical([visible, event_count]).encode('utf-8')).hexdigest()
            previous = db.execute('SELECT fingerprint,version FROM persona_sheet_versions WHERE audience=?',
                                  (audience,)).fetchone()
            version = 1 if previous is None else previous['version'] + int(fingerprint != previous['fingerprint'])
            if previous is None or version != previous['version']:
                db.execute('''INSERT INTO persona_sheet_versions VALUES (?,?,?)
                    ON CONFLICT(audience) DO UPDATE SET fingerprint=excluded.fingerprint,version=excluded.version''',
                           (audience, fingerprint, version))
        return PersonaDocument(**visible, fingerprint=fingerprint, version=version).model_dump()

    def recall(self, audience, query):
        query = query.strip()
        if not query:
            raise DomainError('invalid_persona_query', 422)
        with self.store.connect() as db:
            if not self.enabled(db):
                return {'status': 'unknown', 'evidence': []}
            sources = self.sources(db, audience)
            eligible = self.eligible_claims(db, sources)
            matched = self.eligible_claims(db, sources, query)
            evidence = [{'kind': 'owner_statement', 'claim_id': key, 'source_id': row['source_id'],
                         'quote': row['quote']} for key, row in matched.items()]
            evidence.extend({'kind': 'reviewed_memory', 'card_id': card['id'], 'source_id': card['source_id'],
                             'quote': card['text']} for card in self.cards(db, audience, sources, eligible)
                            if card['kind'] == 'memory' and normalized(query) in normalized(card['text']))
        return {'status': 'evidence' if evidence else 'unknown', 'evidence': evidence[:20]}
