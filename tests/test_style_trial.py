from itertools import cycle

from pydantic import ValidationError
import pytest

from selfhoard.style_trial import StylePair, blind_style_review


def pairs(count, *, contexts=('formal', 'casual'), words=45):
    return [
        StylePair(prompt_id=f'synthetic-{n}', context=context,
                  owner_reply=' '.join([f'primera{n}'] * words),
                  replica_reply=' '.join([f'segunda{n}'] * words),
                  owner_authored=True, independently_completed=True)
        for n, context in zip(range(count), cycle(contexts))
    ]


@pytest.mark.parametrize('samples', [pairs(4), pairs(5, contexts=('formal',)), pairs(5, words=39)])
def test_style_trial_abstains_when_evidence_is_too_small(samples):
    packet, reveal = blind_style_review(samples)
    assert packet == {'status': 'abstain', 'reason': 'insufficient_sample'}
    assert reveal == {}


def test_blind_style_packet_has_no_authorship_labels_or_decision_score(monkeypatch):
    order = iter([0, 1, 1, 0, 1])
    monkeypatch.setattr('selfhoard.style_trial.randbits', lambda _: next(order))
    samples = pairs(5)
    packet, reveal = blind_style_review(samples)
    assert packet['status'] == 'awaiting_blind_review'
    assert packet['rubric'] == ['catchphrases', 'turns_of_phrase', 'rhythm', 'humor', 'register']
    assert set(packet) == {'status', 'rubric', 'pairs'}
    for row, sample in zip(packet['pairs'], samples):
        assert set(row) == {'prompt_id', 'context', 'a', 'b'}
        assert row[reveal[sample.prompt_id]] == sample.owner_reply
    assert blind_style_review(samples + samples)[0]['reason'] == 'duplicate_prompt'


def test_style_trial_requires_independent_owner_samples():
    item = pairs(1)[0].model_dump()
    for key in ('owner_authored', 'independently_completed'):
        with pytest.raises(ValidationError):
            StylePair(**(item | {key: False}))
