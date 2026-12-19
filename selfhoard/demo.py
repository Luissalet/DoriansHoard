from .models import ClaimInput, SourceInput
from .reflection import CardInput, CardReview, ExpressionPattern


def populate(store):
    if store.snapshot()['sources']:
        return
    examples = [
        ('Una forma de trabajar · Ejemplo sintético', 'Prefiero trabajar con objetivos claros y libertad para decidir cómo alcanzarlos.', 'confirmed'),
        ('Un fin de semana · Ejemplo sintético', 'Cuando necesito descansar, prefiero una ruta tranquila a un lugar muy concurrido.', 'confirmed'),
        ('Una elección pendiente · Ejemplo sintético', 'Me interesa aprender a dibujar, aunque todavía no he encontrado una rutina.', 'proposed'),
    ]
    for index, (title, text, state) in enumerate(examples):
        own = state == 'confirmed'
        original = '🧭 Nota de demostración.\r\n' + text if index == 0 else text
        source = store.add_source(SourceInput(
            title=title, text=original, author='owner' if own else 'Participante sintético'))
        claim = store.add_claim(ClaimInput(source_id=source['id'], quote=text, text=text))
        if state == 'confirmed':
            store.review(claim['id'], state)
            fields = dict(title=title, text=text, source_id=source['id'], supporting_claims=[claim['id']])
            if index == 0:
                card = store.add_card(CardInput(kind='criterion', audiences=['third_party'], **fields))
            else:
                card = store.add_card(CardInput(kind='voice', expression=ExpressionPattern(
                    feature='rhythm', context='casual', exact_examples=[text], language='es'), **fields))
            store.review_card(card['id'], CardReview(state='confirmed'))
    store.add_claim(ClaimInput(source_id=source['id'], quote=text,
        text='Quizá el aprendizaje creativo necesite un espacio propio en su semana.', kind='inference'))
