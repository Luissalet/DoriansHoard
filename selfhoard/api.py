from base64 import b64encode
from hashlib import sha256
from pathlib import Path
import secrets
from fastapi import FastAPI, Request, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from .models import Archive, ClaimInput, CorrectionInput, QueryInput, ReviewInput, SourceInput
from .store import DomainError, Store
from .lab import Lab, SCENARIOS, TrialInput, AnswerInput, TrialPageInput
from .agents import AgentHub, GrantInput, SwitchInput, UpdateReview
from .decisions import Decisions, DecisionVault
from .providers import ProviderManager
from .persona_api import install as install_persona
from .reflection_api import install as install_reflection
from .family_sources import install as install_family_sources, withdraw_reference
from .comparison_route import install as install_comparison_route
from .mopple_shadow import Knowledge, SETTING as KNOWLEDGE_SETTING, validate_backend
from .models import StrictModel
from .hoard_link.copilot import COPILOT_PUBLIC_PATHS, install_copilot
from .hoard_link.guard import install_guard
from .hoard_link import family, fam_gestures, fam_open
from .hoard_link.uri_links_element import URI_LINKS_JS
from pydantic import Field


# The shared component inserts this one stylesheet. Keep the rest of the inline-style policy intact.
_uri_link_css = URI_LINKS_JS.split("const STYLE = `", 1)[1].split("`;", 1)[0].encode("utf-8")
URI_LINK_STYLE_HASH = b64encode(sha256(_uri_link_css).digest()).decode("ascii")

from .hoard_link.agentkit import Empty, Tool, ann, call_tool, tool_catalog
from .hoard_link.tokens import check_bearer, read_or_create_token


LINK_ROUTES = frozenset({('/api/agent/tools', 'GET'), ('/api/agent/call', 'POST')})
LINK_PROBE = Tool(
    'dorian_link_health', 'Check the HTTP tool connection. Comprobar la conexión HTTP de herramientas.',
    Empty, ann(read_only=True), lambda ctx, args: {'ok': True, 'app': 'dorian', 'status': 'ready'},
)


class AgentCall(StrictModel):
    tool: str = Field(min_length=1, max_length=80)
    arguments: dict = Field(default_factory=dict)


def create_app(data_dir: Path, frontend_dir: Path | None = None, test_mode=False):
    app = FastAPI(title='Self Hoard', docs_url=None, redoc_url=None, openapi_url=None)
    family.configure('dorian', str(data_dir))
    link_token = read_or_create_token(data_dir / 'mcp-token')
    @app.get('/api/agent/tools')
    def link_tools():
        return {'app': 'dorian', 'instructions': LINK_PROBE.description, 'tools': tool_catalog([LINK_PROBE])}

    @app.post('/api/agent/call')
    def link_call(request: Request, body: dict):
        if not check_bearer(request.headers.get('authorization'), link_token):
            return JSONResponse({'error': 'Invalid MCP token.', 'code': 'unauthorized'}, status_code=401)
        if body.get('name') != LINK_PROBE.name:
            return JSONResponse({'error': 'Unknown tool.', 'code': 'unknown_tool'}, status_code=404)
        if body.get('arguments') not in (None, {}):
            return JSONResponse({'error': 'Link health takes no arguments.', 'code': 'invalid_arguments'}, status_code=400)
        return call_tool([LINK_PROBE], None, LINK_PROBE.name, {})

    stores = {space: Decisions(data_dir / f'{space}.sqlite3') for space in ('personal','demo')}
    vaults = {space: DecisionVault(data_dir / f'decisions-{space}.sqlite3') for space in stores}
    for space in stores:
        vaults[space].purge(stores[space])
    providers = ProviderManager(data_dir / 'providers.sqlite3')
    app.state.providers = providers
    labs = {space: Lab(data_dir / f'lab-{space}.sqlite3') for space in stores}
    agents = AgentHub(data_dir / 'agents.sqlite3')
    # Off (local) unless the owner turns it on; a stored value this version does not know falls back to local.
    knowledge = Knowledge(data_dir, agents.get_setting(KNOWLEDGE_SETTING, 'local'))
    agents.observer = knowledge.observe
    agents.knowledge = knowledge
    app.state.knowledge = knowledge
    sessions: set[str] = set()

    def store(request: Request):
        space = request.headers.get('X-Hoard-Space', 'personal')
        if space not in stores:
            raise DomainError('invalid_space')
        return stores[space]

    def lab(request: Request):
        store(request)
        return labs[request.headers.get('X-Hoard-Space', 'personal')]

    def space_of(request):
        store(request)
        return request.headers.get('X-Hoard-Space', 'personal')

    install_reflection(app,store,space_of,providers,vaults)
    install_family_sources(app, store, space_of)
    install_persona(app, store, space_of)

    def mutate_memory(request, operation):
        result=operation(store(request))
        vaults[space_of(request)].purge(store(request))
        return result

    @app.exception_handler(DomainError)
    async def domain_error(request, exc):
        return JSONResponse({'error': exc.code}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def invalid_fields(request, exc):
        # Do not echo original personal text or secrets in validation errors.
        return JSONResponse({'error':'invalid_fields'},status_code=422)

    @app.middleware('http')
    async def local_boundary(request: Request, call_next):
        # The Host name (DNS rebinding), the cross-site Fetch Metadata rule and the Origin check of the shared guard
        # run before this (install_guard below). What stays here is stricter than the shared rule: the peer must be
        # loopback and an Origin must be exactly this app's own origin (same scheme and port, not just any local one).
        if request.client and request.client.host not in ('127.0.0.1', '::1') and not test_mode:
            return JSONResponse({'error': 'local_only'}, status_code=403)
        origin = request.headers.get('origin')
        if origin and origin != f'{request.url.scheme}://{request.url.netloc}':
            return JSONResponse({'error': 'origin_denied'}, status_code=403)
        # /api/status carries only the version and the memory counters, so the local Hub reads it like any other
        # app's status (with or without its bearer header) and no owner session is needed for it.
        if request.url.path == '/api/status' and request.method in ('GET', 'HEAD'):
            pass
        elif (request.url.path, request.method) in LINK_ROUTES:
            # Only the probe catalog and its token-checked call are available here.
            pass
        elif request.url.path.startswith('/api/') and request.url.path not in ('/api/session', *COPILOT_PUBLIC_PATHS, *fam_open.OPEN_PUBLIC_PATHS):
            if request.headers.get('authorization'):
                return JSONResponse({'error': 'owner_session_required'}, status_code=403)
            if request.cookies.get('hoard_session') not in sessions:
                return JSONResponse({'error': 'session_required'}, status_code=401)
            if request.method not in ('GET', 'HEAD') and request.headers.get('X-Hoard-Request') != '1':
                return JSONResponse({'error': 'request_header_required'}, status_code=403)
        length = request.headers.get('content-length', '0')
        try:
            if int(length) > 8_000_000:
                return JSONResponse({'error': 'file_too_large'}, status_code=413)
        except ValueError:
            return JSONResponse({'error': 'invalid_length'}, status_code=400)
        if request.method in ('POST', 'PUT', 'PATCH'):
            parts, size = [], 0
            async for chunk in request.stream():
                size += len(chunk)
                if size > 8_000_000:
                    return JSONResponse({'error': 'file_too_large'}, status_code=413)
                parts.append(chunk)
            request._body = b''.join(parts)
        response = await call_next(request)
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'no-referrer'
        # font-src keeps data: because Dorian's own stylesheet inlines its Manrope @font-face as a data: URI; style-src has no
        # 'unsafe-inline' (the shared launcher styles its panel with a constructed stylesheet).
        response.headers['Content-Security-Policy'] = f"default-src 'self'; connect-src 'self'; font-src 'self' data:; img-src 'self' data:; style-src 'self' 'sha256-{URI_LINK_STYLE_HASH}'; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
        return response

    @app.get('/api/session')
    def session(request: Request):
        token = request.cookies.get('hoard_session')
        if token not in sessions:
            if len(sessions) >= 100:
                sessions.clear()
            token = secrets.token_urlsafe(32)
            sessions.add(token)
        response = JSONResponse({'service': 'dorian', 'mode': 'local', 'version': '0.1.0'})
        response.set_cookie('hoard_session', token, httponly=True, samesite='strict')
        return response

    @app.get('/api/status')
    def status():
        return {'mode': 'local', 'version': '0.1.0', 'knowledge': knowledge.summary()}

    @app.get('/api/settings')
    def app_settings():
        return {KNOWLEDGE_SETTING: knowledge.backend}

    @app.patch('/api/settings')
    def change_settings(data: dict):
        # Owner session only (the local boundary above); no agent tool can reach this.
        if not data or set(data) - {KNOWLEDGE_SETTING}:
            raise DomainError('invalid_setting', 422)
        backend = validate_backend(data[KNOWLEDGE_SETTING])
        agents.set_setting(KNOWLEDGE_SETTING, backend)
        knowledge.backend = backend
        return {KNOWLEDGE_SETTING: backend}

    @app.get('/api/archive')
    def archive(request: Request):
        return store(request).snapshot()

    @app.get('/api/agents')
    def agent_settings(request: Request):
        return agents.owner_state(space_of(request))

    @app.post('/api/agents/switch')
    def agent_switch(data: SwitchInput, request: Request):
        return agents.set_enabled(space_of(request), data.enabled)

    @app.post('/api/agents/grants')
    def agent_grant(data: GrantInput, request: Request):
        import sys
        result = agents.grant(space_of(request), data)
        result['mcp_config'] = {'mcpServers': {'selfhoard': {
            'command': sys.executable,
            'args': [str(Path(__file__).with_name('mcp_server.py').resolve())],
            'env': {'SELFHOARD_URL': str(request.base_url).rstrip('/'), 'SELFHOARD_TOKEN': result['token']}
        }}}
        return result

    @app.delete('/api/agents/grants/{grant_id}')
    def agent_revoke(grant_id: str, request: Request):
        return agents.revoke(space_of(request), grant_id)

    @app.post('/api/agents/updates/{update_id}/review')
    def agent_review(update_id: str, data: UpdateReview, request: Request):
        return agents.review_update(space_of(request), update_id, data.state)

    @app.delete('/api/agents/updates/{update_id}')
    def agent_delete_update(update_id: str, request: Request):
        return agents.delete_update(space_of(request), update_id)

    @app.get('/api/agents/export')
    def agent_export(request: Request):
        state = agents.owner_state(space_of(request))
        return {'format': 'selfhoard.ai-report', 'version': 1, 'space': space_of(request),
                'updates': state['updates'], 'audit': state['audit']}

    @app.post('/agent/call')
    def agent_call(data: AgentCall, request: Request):
        auth = request.headers.get('Authorization', '')
        if not auth.startswith('Bearer ') or len(auth) > 200:
            raise DomainError('agent_unauthorized', 401)
        return agents.call(auth[7:], data.tool, data.arguments, stores, labs)

    @app.post('/api/sources')
    def source(data: SourceInput, request: Request):
        return store(request).add_source(data)

    @app.post('/api/claims')
    def claim(data: ClaimInput, request: Request):
        return store(request).add_claim(data)

    @app.post('/api/claims/{claim_id}/review')
    def review(claim_id: str, data: ReviewInput, request: Request):
        return mutate_memory(request,lambda memory: memory.review(claim_id, data.state))

    @app.post('/api/claims/{claim_id}/correct')
    def correct(claim_id: str, data: CorrectionInput, request: Request):
        return mutate_memory(request,lambda memory: memory.review(claim_id, 'rejected', data.reason))

    @app.get('/api/sources/{source_id}/deletion')
    def deletion(source_id: str, request: Request):
        return store(request).delete_source(source_id, dry_run=True)

    @app.delete('/api/sources/{source_id}')
    def remove_source(source_id: str, request: Request):
        removed = mutate_memory(request, lambda memory: memory.delete_source(source_id))
        if space_of(request) == 'personal':
            removed['family_reference'] = withdraw_reference(store(request), source_id)
        return removed

    @app.post('/api/search')
    def search(data: QueryInput, request: Request):
        return store(request).search(data.query, data.as_of)

    @app.get('/api/export')
    def export(request: Request, format: str = 'json'):
        if format == 'md':
            return Response(store(request).markdown(), media_type='text/markdown',
                            headers={'Content-Disposition': 'attachment; filename="SelfHoard.md"'})
        if format != 'json':
            raise DomainError('invalid_format')
        return JSONResponse(store(request).snapshot(), headers={'Content-Disposition': 'attachment; filename="SelfHoard.json"'})

    @app.post('/api/restore')
    def restore(data: Archive, request: Request):
        return store(request).restore(data)

    @app.post('/api/demo')
    def seed_demo(request: Request):
        if request.headers.get('X-Hoard-Space') != 'demo':
            raise DomainError('demo_space_required')
        from .demo import populate
        populate(stores['demo'])
        return {'ok': True}

    @app.get('/api/lab/scenarios')
    def scenarios():
        return SCENARIOS

    @app.get('/api/lab/trials')
    def trials(request: Request):
        return lab(request).history()

    @app.post('/api/lab/trials')
    def trial(data: TrialInput, request: Request):
        return lab(request).create(data)

    @app.get('/api/lab/trials/page')
    def trial_page(request: Request, offset: int = Query(default=0, ge=0),
                   limit: int = Query(default=25, ge=1, le=100), answered: bool | None = None):
        return lab(request).page(TrialPageInput(offset=offset, limit=limit, answered=answered))

    @app.get('/api/lab/trials/{trial_id}')
    def read_trial(trial_id: str, request: Request):
        return lab(request).get(trial_id)

    @app.post('/api/lab/trials/{trial_id}/answer')
    def answer(trial_id: str, data: AnswerInput, request: Request):
        return lab(request).answer(trial_id, data.choice)

    @app.delete('/api/lab/trials')
    def clear_trials(request: Request):
        lab(request).clear()
        return {'ok': True}

    # The judges of the comparisons Dorian sends read the request's references and file their judgment here.
    install_comparison_route(app, stores, agents)
    fam_open.install_fastapi(app, timeout_s=3.0)
    # Dorian serves its own page, so the family's look and gestures are wired here.
    fam_gestures.install_fastapi(app, app_id='dorian', name="Dorian's Hoard")
    # The shared Faustus assistant panel: routes and launcher go before the static catch-all.
    install_copilot(app, 'dorian', str(data_dir), app_name="Dorian's Hoard")
    if frontend_dir and frontend_dir.is_dir():
        app.mount('/', StaticFiles(directory=frontend_dir, html=True), name='ui')
    # The shared request guard, outermost: loopback Host (plus DORIAN_ALLOWED_HOSTS for a LAN name or a tailnet),
    # Fetch Metadata and Origin rules. The Host used to be checked by hand against three names; the port is not
    # enforced here because the exact-origin rule above already pins it.
    install_guard(app, port_getter=lambda: 0, allowed_env='DORIAN_ALLOWED_HOSTS',
                  allowed_hosts=('testserver',) if test_mode else ())
    return app
