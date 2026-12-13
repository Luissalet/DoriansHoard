"""Measure a supplied timed transcript without reading or changing the archive."""
from statistics import median
from pydantic import AliasChoices, BaseModel, Field, model_validator
from .models import StrictModel
from .store import DomainError


class Mark(BaseModel):
    start: float = Field(ge=0, strict=True, allow_inf_nan=False, validation_alias=AliasChoices('start', 'start_time'))
    end: float = Field(gt=0, strict=True, allow_inf_nan=False, validation_alias=AliasChoices('end', 'end_time'))
    speaker: str | int | None = Field(default=None, validation_alias=AliasChoices('speaker', 'speaker_id'))

    @model_validator(mode='after')
    def valid_interval(self):
        if self.end - self.start < 0.000001:
            raise ValueError('invalid_interval')
        return self


class Word(Mark):
    word: str
    probability: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)


class Segment(Mark):
    text: str


class Transcript(BaseModel):
    segments: list[Segment] | None = None
    words: list[Word] | None = None
    language: str | None = None


class RhythmInput(StrictModel):
    transcript: Transcript


def speech_rhythm(data: RhythmInput):
    transcript = data.transcript
    # Prefer diarized segments to a flattened word list that may lack speaker IDs.
    marks = sorted(transcript.segments or transcript.words or [], key=lambda m: m.start)
    if not marks:
        raise DomainError('missing_timestamps', 422)

    # Exclude every member of an overlap, including nested intervals.
    overlaps = set()
    furthest = 0
    for i, mark in enumerate(marks[1:], 1):
        if mark.start < marks[furthest].end:
            overlaps.update((furthest, i))
        if mark.end > marks[furthest].end:
            furthest = i

    samples, pauses = {}, {}
    previous = None
    for i, mark in enumerate(marks):
        word = isinstance(mark, Word)
        text = (mark.word if word else mark.text).strip()
        if not text or i in overlaps:
            previous = None
            continue
        speaker = str(mark.speaker).strip() if mark.speaker is not None else ''
        phrases = samples.setdefault(speaker, [])
        gaps = pauses.setdefault(speaker, [])
        gap = round(mark.start - phrases[-1]['end'], 6) if speaker == previous else None
        if gap is not None and gap >= 0.5:
            gaps.append(gap)
        if word and gap is not None and gap < 0.5 and len(phrases[-1]['text']) + len(text) < 1000:
            phrase = phrases[-1]
            phrase['text'] += ' ' + text
            phrase['end'] = mark.end
            if mark.probability is not None:
                phrase['min_probability'] = min(phrase.get('min_probability', 1), mark.probability)
        else:
            phrase = {'start': mark.start, 'end': mark.end, 'text': text}
            if word and mark.probability is not None:
                phrase['min_probability'] = mark.probability
            phrases.append(phrase)
        previous = speaker

    profiles = []
    for speaker, phrases in samples.items():
        seconds = sum(p['end'] - p['start'] for p in phrases)
        count = sum(len(p['text'].split()) for p in phrases)
        gaps = pauses[speaker]
        rate = count * 60 / seconds
        metrics = {
            'words_per_minute': round(rate, 1) or rate,
            'median_pause_seconds': round(median(gaps), 3) if gaps else None,
            'pause_count': len(gaps), 'words': count,
        }
        profiles.append({
            'speaker': speaker, 'speech_seconds': round(seconds, 3), 'samples': phrases,
            **metrics, 'cadence': {'version': 'hoard.cadence/v1', **metrics},
        })
    return {'language': transcript.language or '', 'profiles': profiles, 'overlapping_marks': len(overlaps)}
