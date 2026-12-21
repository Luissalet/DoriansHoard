"""An agent reading the reflection gets consent, portrait and memories from one moment of the store."""
from selfhoard.agents import AgentHub, TOOLS
from selfhoard.reflection import Reflection, PersonaInput, CardInput, CardReview


def test_read_reflection_never_sends_memories_with_a_withdrawn_consent(tmp_path):
    memory = Reflection(tmp_path / 'memory.db')
    memory.save_persona(PersonaInput(name='Synthetic Alba', consent=True))
    item = memory.add_card(CardInput(title='Synthetic words', text='Bueno, vamos por partes.'))
    memory.review_card(item['id'], CardReview(state='confirmed'))
    real, calls = memory.persona, []

    def persona():
        calls.append(1)
        if len(calls) == 2:      # the owner withdraws consent while the agent read is under way
            memory.save_persona(PersonaInput(name='Synthetic Alba', consent=False))
        return real()

    memory.persona = persona
    hub = AgentHub.__new__(AgentHub)
    hub.knowledge = None      # no central memory attached
    grant = {'space': 'personal', 'name': 'Synthetic reader', 'scopes': '["reflection.read"]', 'expires_at': ''}
    out = hub.dispatch(None, grant, 'read_reflection', TOOLS['read_reflection'][1].model_validate({}), memory, None)
    if out['revision'] == 'disabled':
        assert out['profile'] is None and out['memories'] == []
    else:
        assert out['profile']['consent'] is True and out['memories']


def test_read_reflection_is_disabled_when_consent_was_withdrawn_before(tmp_path):
    memory = Reflection(tmp_path / 'memory.db')
    memory.save_persona(PersonaInput(name='Synthetic Alba', consent=True))
    item = memory.add_card(CardInput(title='Synthetic words', text='Bueno, vamos por partes.'))
    memory.review_card(item['id'], CardReview(state='confirmed'))
    memory.save_persona(PersonaInput(name='Synthetic Alba', consent=False))
    hub = AgentHub.__new__(AgentHub)
    hub.knowledge = None      # no central memory attached
    grant = {'space': 'personal', 'name': 'Synthetic reader', 'scopes': '["reflection.read"]', 'expires_at': ''}
    out = hub.dispatch(None, grant, 'read_reflection', TOOLS['read_reflection'][1].model_validate({}), memory, None)
    assert out['revision'] == 'disabled' and out['profile'] is None and out['memories'] == []