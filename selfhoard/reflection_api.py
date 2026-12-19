"""Owner-session routes for the reflection and its explicit model destination."""
from fastapi import Request
from pydantic import Field
from .models import StrictModel
from .reflection import PersonaInput, CardInput, CardReview, ChatPreviewInput, SendInput
from .providers import ProviderInput
from .speech_rhythm import RhythmInput, speech_rhythm
from .procedure_archive import archive_procedure_evaluation, archive_procedure_progress
from .procedure_results import (
    EvaluationFileRole, EvaluationNameInput, read_evaluation_file_preview, read_procedure_progress, set_evaluation_name,
)
from .style_review_archive import archive_external_style_judgment, archive_owner_style_review
from .decisions import EpisodeInput, FitInput, PredictInput, BlindAnswer
from .card_comparisons import (
    AttachRequest, ComparisonFileSearch, ComparisonFileSelection, ComparisonInputQuery, OwnerStyleInput, ProcedureInput, StyleInput,
    attach, attach_style_result, comparison_file, comparison_files, comparison_projects, delivery_get,
    list_comparison_deliveries, material, procedure_case_counts,
    read_attached_style_pair, read_comparison_input, read_style_contrast, read_style_judgment, resume, save_owner_style_review, send_procedures, send_style,
)


class NetworkPolicy(StrictModel):
    local_only: bool


class InterviewEvent(StrictModel):
    kind: str = Field(max_length=30)
    action: str = Field(max_length=30)


def install(app, store, space_of, providers, vaults):
    def purge(request):
        vaults[space_of(request)].purge(store(request))

    @app.get('/api/reflection')
    def reflection(request: Request):
        memory=store(request)
        return memory.persona() | {'cards':memory.cards(include_proposals=True),'conversations':memory.conversations()}

    @app.post('/api/reflection/persona')
    def persona(data: PersonaInput, request: Request):
        return store(request).save_persona(data)

    @app.patch('/api/reflection/persona')
    def patch_persona(data: PersonaInput, request: Request):
        # Only the fields present in the body are merged into the stored portrait.
        return store(request).patch_persona({k: getattr(data, k) for k in data.model_fields_set})

    @app.post('/api/reflection/speech-rhythm')
    def rhythm(data: RhythmInput):
        return speech_rhythm(data)

    @app.post('/api/reflection/cards')
    def card(data: CardInput, request: Request):
        return store(request).add_card(data)

    @app.post('/api/claims/{claim_id}/reflection-card')
    def claim_card(claim_id: str, request: Request):
        return store(request).card_from_claim(claim_id)

    @app.post('/api/reflection/cards/{card_id}/review')
    def review(card_id: str, data: CardReview, request: Request):
        result=store(request).review_card(card_id,data)
        purge(request)
        return result

    @app.get('/api/reflection/cards/{card_id}/comparison-material')
    def comparison_material(card_id: str, request: Request):
        return material(store(request), card_id)

    @app.get('/api/reflection/comparisons')
    def comparisons(request: Request):
        return list_comparison_deliveries(store(request))

    @app.get('/api/reflection/cards/{card_id}/comparison-projects')
    def projects_for_comparison(card_id: str, request: Request):
        return comparison_projects(store(request), card_id, space_of(request))

    @app.post('/api/reflection/comparison-files')
    def files_for_comparison(data: ComparisonFileSearch):
        return comparison_files(data)

    @app.post('/api/reflection/comparison-file')
    def select_file_for_comparison(data: ComparisonFileSelection):
        return comparison_file(data)

    @app.post('/api/reflection/style-comparisons')
    def attach_style_comparison(data: AttachRequest, request: Request):
        return attach(store(request), data)

    @app.get('/api/reflection/family-deliveries/{request_id}')
    def family_delivery(request_id: str, request: Request):
        return delivery_get(store(request), request_id)

    @app.post('/api/reflection/comparison-input')
    def comparison_input(data: ComparisonInputQuery, request: Request):
        return read_comparison_input(store(request), data)

    @app.post('/api/reflection/cards/{card_id}/style-comparison')
    def send_style_comparison(card_id: str, data: StyleInput, request: Request):
        return send_style(store(request), card_id, data, space_of(request))

    @app.post('/api/reflection/cards/{card_id}/style-review')
    def save_style_review(card_id: str, data: OwnerStyleInput, request: Request):
        return save_owner_style_review(store(request), card_id, data)

    @app.post('/api/reflection/cards/{card_id}/procedure-comparison')
    def send_procedure_comparison(card_id: str, data: ProcedureInput, request: Request):
        return send_procedures(store(request), card_id, data, space_of(request))

    @app.post('/api/reflection/cards/{card_id}/comparisons/{request_id}/resume')
    def resume_comparison(card_id: str, request_id: str, request: Request):
        archive = store(request)
        receipt = resume(archive, card_id, request_id)
        counts = procedure_case_counts(archive, card_id, request_id, receipt)
        return {**receipt, 'case_counts': counts} if counts else receipt

    @app.post('/api/reflection/cards/{card_id}/comparisons/{request_id}/attach')
    def attach_comparison_result(card_id: str, request_id: str, request: Request):
        return attach_style_result(store(request), card_id, request_id)

    @app.get('/api/reflection/cards/{card_id}/comparisons/{request_id}/judgment')
    def comparison_judgment(card_id: str, request_id: str, request: Request):
        return read_style_judgment(store(request), card_id, request_id)

    @app.get('/api/reflection/cards/{card_id}/comparisons/{request_id}/attached-style-pair')
    def attached_style_pair(card_id: str, request_id: str, request: Request):
        return read_attached_style_pair(store(request), card_id, request_id)

    @app.get('/api/reflection/cards/{card_id}/comparisons/{request_id}/style-contrast')
    def style_contrast(card_id: str, request_id: str, request: Request, external_request_id: str | None = None):
        return read_style_contrast(store(request), card_id, request_id, external_request_id)

    @app.get('/api/reflection/cards/{card_id}/comparisons/{request_id}/procedure-file-preview')
    def procedure_file_preview(card_id: str, request_id: str, request: Request,
                               case_key: str, file_role: EvaluationFileRole):
        return read_evaluation_file_preview(store(request), card_id, request_id, case_key, file_role)

    @app.post('/api/reflection/cards/{card_id}/comparisons/{request_id}/evaluation-name')
    def name_evaluation(card_id: str, request_id: str, data: EvaluationNameInput, request: Request):
        return set_evaluation_name(store(request), card_id, request_id, data.name)

    @app.get('/api/reflection/cards/{card_id}/comparisons/{request_id}/procedure-progress')
    def procedure_progress(card_id: str, request_id: str, request: Request, previous_request_id: str | None = None):
        return read_procedure_progress(store(request), card_id, request_id, previous_request_id)

    @app.post('/api/reflection/cards/{card_id}/comparisons/{request_id}/archive-procedure-progress')
    def archive_progress(card_id: str, request_id: str, request: Request, previous_request_id: str):
        return archive_procedure_progress(store(request), card_id, request_id, previous_request_id)

    @app.post('/api/reflection/cards/{card_id}/comparisons/{request_id}/archive')
    def archive_evaluation(card_id: str, request_id: str, request: Request):
        return archive_procedure_evaluation(store(request), card_id, request_id)

    @app.post('/api/reflection/cards/{card_id}/comparisons/{request_id}/archive-style-comparison')
    def archive_style_comparison(card_id: str, request_id: str, request: Request):
        return archive_external_style_judgment(store(request), card_id, request_id)

    @app.post('/api/reflection/cards/{card_id}/comparisons/{request_id}/archive-style-review')
    def archive_style_review(card_id: str, request_id: str, request: Request):
        return archive_owner_style_review(store(request), card_id, request_id)

    @app.delete('/api/reflection/cards/{card_id}')
    def delete_card(card_id: str, request: Request):
        result=store(request).delete_card(card_id)
        purge(request)
        return result

    @app.get('/api/reflection/interview')
    def interview(request: Request, language: str='es'):
        return store(request).interview(language)

    @app.post('/api/reflection/interview')
    def interview_event(data: InterviewEvent, request: Request):
        return store(request).interview_event(data.kind,data.action)

    @app.post('/api/reflection/preview')
    def preview(data: ChatPreviewInput, request: Request):
        return store(request).preview(data,providers.get_provider(data.provider_id))

    @app.post('/api/reflection/send')
    async def send(data: SendInput, request: Request):
        memory=store(request)
        packet=memory.prepared(data.packet_id,data.digest)
        memory.begin_send(packet['id'])
        try:
            answer,usage=await providers.generate(packet['provider_id'],packet['payload'])
            return memory.complete(packet,answer,usage)
        except Exception:
            memory.fail(packet['id'])
            raise

    @app.delete('/api/reflection/conversations/{conversation_id}')
    def delete_conversation(conversation_id: str, request: Request):
        return store(request).delete_conversation(conversation_id)

    @app.post('/api/reflection/turns/{turn_id}/source')
    def file_turn(turn_id: str, request: Request):
        return store(request).file_turn(turn_id)

    @app.get('/api/providers')
    def provider_settings():
        return providers.list()

    @app.get('/api/providers/local-models')
    async def local_models():
        return await providers.available_local_models()

    @app.post('/api/providers/policy')
    def network_policy(data: NetworkPolicy):
        return providers.set_policy(data.local_only)

    @app.post('/api/providers')
    def add_provider(data: ProviderInput):
        return providers.save(data)

    @app.put('/api/providers/{provider_id}')
    def edit_provider(provider_id: str, data: ProviderInput):
        return providers.save(data,provider_id)

    @app.delete('/api/providers/{provider_id}')
    def delete_provider(provider_id: str):
        return providers.delete(provider_id)

    @app.get('/api/decisions')
    def decisions(request: Request):
        memory=store(request)
        return {'episodes':memory.episodes(),'models':memory.models(),
                'trials':vaults[space_of(request)].history(memory)}

    @app.post('/api/decisions/episodes')
    def episode(data: EpisodeInput, request: Request):
        return store(request).add_episode(data)

    @app.post('/api/decisions/fit')
    def fit(data: FitInput, request: Request):
        return store(request).fit(data.domain)

    @app.post('/api/decisions/predict')
    def predict(data: PredictInput, request: Request):
        return store(request).predict(data)

    @app.post('/api/decisions/trials')
    def blind_trial(data: PredictInput, request: Request):
        return vaults[space_of(request)].create(store(request),data)

    @app.post('/api/decisions/trials/{trial_id}/answer')
    def answer_trial(trial_id: str, data: BlindAnswer, request: Request):
        return vaults[space_of(request)].answer(store(request),trial_id,data)

    @app.delete('/api/decisions/trials')
    def clear_trials(request: Request):
        return vaults[space_of(request)].clear()
