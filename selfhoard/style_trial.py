"""Prepare a blind style review; independent of the decision scores and storage."""
import re
from secrets import randbits
from typing import Literal

from pydantic import Field

from .models import StrictModel
from .persona_sheet import StyleContext

MINIMUM_PAIRS = 5
MINIMUM_CONTEXTS = 2
MINIMUM_WORDS = 40
RUBRIC = ('catchphrases', 'turns_of_phrase', 'rhythm', 'humor', 'register')


class StylePair(StrictModel):
    prompt_id: str = Field(min_length=1, max_length=100)
    context: StyleContext
    owner_reply: str = Field(min_length=1, max_length=8000)
    replica_reply: str = Field(min_length=1, max_length=8000)
    owner_authored: Literal[True]
    independently_completed: Literal[True]


def blind_style_review(pairs: list[StylePair]):
    """Return a blind packet and a separate reveal key, or abstain without samples."""
    seen = set()
    eligible = []
    for pair in pairs:
        if pair.prompt_id in seen:
            return {'status': 'abstain', 'reason': 'duplicate_prompt'}, {}
        seen.add(pair.prompt_id)
        if all(len(re.findall(r"\b\w+\b", text)) >= MINIMUM_WORDS
               for text in (pair.owner_reply, pair.replica_reply)):
            eligible.append(pair)
    if len(eligible) < MINIMUM_PAIRS or len({pair.context for pair in eligible}) < MINIMUM_CONTEXTS:
        return {'status': 'abstain', 'reason': 'insufficient_sample'}, {}

    blind, reveal = [], {}
    for pair in eligible:
        owner_slot = 'b' if randbits(1) else 'a'
        a, b = ((pair.owner_reply, pair.replica_reply) if owner_slot == 'a'
                else (pair.replica_reply, pair.owner_reply))
        blind.append({'prompt_id': pair.prompt_id, 'context': pair.context, 'a': a, 'b': b})
        reveal[pair.prompt_id] = owner_slot
    return {'status': 'awaiting_blind_review', 'rubric': list(RUBRIC), 'pairs': blind}, reveal
