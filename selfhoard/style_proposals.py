"""Deterministic style candidates for the existing expression review queue."""

from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
import json
import re


WORD = re.compile(r"[^\W\d_]+(?:['’-][^\W\d_]+)*")
SENTENCE = re.compile(r'[^\n.!?;]+[.!?;]*')
STOP = frozenset('a al con de del el en la las lo los o para por que se un una y the a an and of to in is it or'.split())
FILLERS = frozenset(('a ver', 'bueno', 'en fin', 'o sea', 'pues', 'vaya', 'i mean', 'well', 'you know'))
CONNECTORS = frozenset(('además', 'al final', 'así que', 'en cambio', 'entonces', 'por tanto', 'sin embargo',
                        'also', 'however', 'in contrast', 'so', 'therefore'))
HUMOR = frozenset(('de broma', 'es broma', 'just kidding', 'solo bromeo', 'solo bromeo', 'it was a joke'))
REGISTER = {
    'casual': frozenset(('anda', 'genial', 'oye', 'qué tal', 'hey', 'cool')),
    'formal': frozenset(('agradezco', 'atentamente', 'por favor', 'thank you', 'kind regards', 'please')),
    'technical': frozenset(('a tiempo de ejecución', 'caso de prueba', 'test case', 'runtime', 'version control')),
    'intimate': frozenset(('cariño', 'te quiero', 'i love you')),
}
PER_FEATURE_LIMIT = 12
MAX_LITERAL = 1000


@dataclass(frozen=True, order=True)
class Occurrence:
    source_id: str
    start: int
    end: int
    text: str
    context: str

    def reference(self):
        return self.source_id, self.start, self.end, sha256(self.text.encode('utf-8')).hexdigest()

    def evidence(self):
        return {'source_id': self.source_id, 'start': self.start, 'end': self.end,
                'text': self.text, 'context': self.context}


def authorized_spans(source):
    """Read both original two-item spans and newly annotated spans."""
    for start, end, *annotation in source['spans']:
        yield start, end, annotation[0] if annotation else 'general'


def verified_occurrences(sources, references):
    evidence = {}
    for source_id, start, end, digest in references:
        source = sources.get(source_id)
        if source is None or not 0 <= start < end <= len(source['text']):
            continue
        contexts = {context for left, right, context in authorized_spans(source) if left <= start and end <= right}
        text = source['text'][start:end]
        if not contexts or not text.strip() or sha256(text.encode('utf-8')).hexdigest() != digest:
            continue
        contexts.discard('general')
        context = next(iter(contexts)) if len(contexts) == 1 else 'general'
        evidence[(source_id, start, end)] = Occurrence(source_id, start, end, text, context)
    return tuple(sorted(evidence.values()))


def confidence(source_count, contexts):
    if source_count < 2:
        return 'low'
    return 'high' if source_count >= 3 and len(set(contexts) - {'general'}) >= 2 else 'moderate'


def describe(occurrences):
    source_count = len({item.source_id for item in occurrences})
    contexts = sorted({item.context for item in occurrences})
    return {'source_count': source_count, 'contexts': contexts,
            'confidence': confidence(source_count, contexts),
            'occurrences': [item.evidence() for item in occurrences]}


def candidate_occurrences(sources):
    groups = defaultdict(set)

    def add(feature, cue, source_id, start, end, text):
        if len(text) <= MAX_LITERAL:
            groups[(feature, cue)].add(Occurrence(source_id, start, end, text, 'general').reference())

    for source_id, source in sources.items():
        for left, right, context in authorized_spans(source):
            for sentence in SENTENCE.finditer(source['text'], left, right):
                text = sentence.group().strip()
                tokens = list(WORD.finditer(sentence.group()))
                if not tokens:
                    continue
                length = len(tokens)
                rhythm = 'short' if length <= 8 else 'medium' if length <= 18 else 'long'
                start = sentence.start() + len(sentence.group()) - len(sentence.group().lstrip())
                add('rhythm', rhythm, source_id, start, start + len(text), text)
                if context != 'general':
                    add('register', context, source_id, start, start + len(text), text)

                for index, token in enumerate(tokens):
                    for size in range(1, min(4, length - index) + 1):
                        last = tokens[index + size - 1]
                        start, end = sentence.start() + token.start(), sentence.start() + last.end()
                        literal = source['text'][start:end]
                        words = tuple(word.group().casefold() for word in tokens[index:index + size])
                        if size > 1:
                            previous = tokens[index + size - 2]
                            gap = sentence.group()[previous.end():last.start()]
                            if not gap.isspace():
                                break
                        cue = ' '.join(words)
                        if size > 1 and words[0] not in STOP and words[-1] not in STOP:
                            add('turn_of_phrase', cue, source_id, start, end, literal)
                        if cue in FILLERS:
                            add('catchphrase', cue, source_id, start, end, literal)
                        if cue in CONNECTORS:
                            add('rhythm', f'connector:{cue}', source_id, start, end, literal)
                        if cue in HUMOR or re.fullmatch(r'(?:ja){2,}|(?:ha){2,}', cue):
                            add('humor', cue, source_id, start, end, literal)
                        for register, markers in REGISTER.items():
                            if cue in markers:
                                add('register', register, source_id, start, end, literal)

    candidates = []
    for (feature, cue), references in groups.items():
        if len(references) < 2:
            continue
        occurrences = verified_occurrences(sources, references)
        if len(occurrences) >= 2:
            candidates.append((feature, cue, occurrences))

    counts = defaultdict(int)
    for feature, cue, occurrences in sorted(
        candidates, key=lambda item: (item[0], -len({match.source_id for match in item[2]}),
                                      -len(item[2]), -len(item[1]), item[1])
    ):
        if counts[feature] < PER_FEATURE_LIMIT:
            counts[feature] += 1
            yield feature, cue, occurrences


def signature(feature, cue):
    return sha256(f'{feature}\0{cue}'.encode('utf-8')).hexdigest()


def encode_occurrences(occurrences):
    return json.dumps([item.reference() for item in occurrences], separators=(',', ':'))


def proposal_support(row, sources):
    return verified_occurrences(sources, json.loads(row['occurrences']))


def support_revision(occurrences):
    evidence = [item.evidence() for item in occurrences]
    serialized = json.dumps(evidence, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return sha256(serialized.encode('utf-8')).hexdigest()


def proposal_context(signal, occurrences):
    if signal in REGISTER:
        return signal
    contexts = {item.context for item in occurrences}
    return next(iter(contexts)) if len(contexts) == 1 else 'general'


def representative_examples(occurrences):
    """Prefer one example per source before selecting additional variants."""
    first = {}
    remaining = {}
    for item in occurrences:
        previous = first.setdefault(item.source_id, item)
        if previous.text != item.text:
            remaining.setdefault((item.source_id, item.text), item)
    return [*first.values(), *remaining.values()][:8]


def enqueue(store, audience):
    from .persona_sheet import PersonaSheet
    from .reflection import CardInput, ExpressionPattern
    from .store import DomainError

    with store.connect() as db:
        if not PersonaSheet.enabled(db):
            raise DomainError('persona_consent_required', 409)
        sources = PersonaSheet.sources(db, audience)
        existing = {row['signature']: row for row in db.execute('''
            SELECT p.signature,p.card_id,p.occurrences,c.state FROM persona_style_proposals p
            JOIN cards c ON c.id=p.card_id WHERE p.audience=?
        ''', (audience,))}
        created = updated = 0
        for feature, cue, support in candidate_occurrences(sources):
            key = signature(feature, cue)
            encoded = encode_occurrences(support)
            if (row := existing.get(key)) is not None:
                if row['state'] == 'proposed' and encoded != row['occurrences']:
                    db.execute('UPDATE persona_style_proposals SET occurrences=? WHERE card_id=?',
                               (encoded, row['card_id']))
                    updated += 1
                continue
            signal = cue if feature == 'register' or (feature == 'rhythm' and not cue.startswith('connector:')) else (
                'connector' if feature == 'rhythm' else 'expression')
            first = support[0]
            audiences = ['third_party'] if audience == 'third_party' else []
            card = store.add_card(CardInput(kind='voice', title=feature, text=first.text, source_id=first.source_id,
                audiences=audiences, expression=ExpressionPattern(feature=feature,
                    context=proposal_context(signal, support), exact_examples=[first.text])),
                transaction=db, index_only=True)
            db.execute('INSERT INTO persona_style_proposals VALUES (?,?,?,?,?)',
                       (card['id'], audience, key, signal, encoded))
            created += 1
    return {'audience': audience, 'created': created, 'updated': updated}
