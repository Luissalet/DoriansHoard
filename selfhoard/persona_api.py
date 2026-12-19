"""Owner-only permission management under the existing local session boundary."""
from fastapi import Request

from .persona_sheet import Audience, PersonaSheet, SourcePermission
from .style_proposals import enqueue


def install(app, store, space_of):
    @app.post('/api/persona/proposals/{audience}')
    def propose_styles(audience: Audience, request: Request):
        return enqueue(store(request), audience)

    @app.get('/api/persona/sheets/{audience}')
    def read_persona(audience: Audience, request: Request):
        return PersonaSheet(store(request)).read(space_of(request), audience)

    @app.get('/api/persona/sources/{audience}')
    def persona_permissions(audience: Audience, request: Request):
        return PersonaSheet(store(request)).permissions(audience)

    @app.put('/api/persona/sources/{audience}/{source_id}')
    def authorize_source(audience: Audience, source_id: str, permission: SourcePermission, request: Request):
        return PersonaSheet(store(request)).authorize(audience, source_id, permission)

    @app.delete('/api/persona/sources/{audience}/{source_id}')
    def revoke_source(audience: Audience, source_id: str, request: Request):
        return PersonaSheet(store(request)).revoke(audience, source_id)
