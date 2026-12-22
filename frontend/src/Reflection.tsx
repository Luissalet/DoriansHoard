import { CopyFamilyAddress, FamilyText, MissingFamilyItem, useFamilyArrival } from "./Family";
import { FileFamilyItem, RelatedSources } from "./FamilySources";
import { CardComparisons } from "./CardComparisons";
import { SpeechRhythm } from "./SpeechRhythm";
import { ComparisonHistory, type ComparisonFilters, type ComparisonLocation } from "./ComparisonHistory";
import { LinkedItem } from "./open-uri";
import { ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  MessageCircle,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { API, Locale, searchText, useText, Status, kindLabels } from "./shared";
import { ModelSettings, Provider } from "./ModelSettings";
import { changedFields, editorSnapshot, onRefresh, rebaseForm, setView } from "./copilot-context";
import { useEditorContext } from "./copilot-react";
import { Frame } from "./Shell";

export type ReflectionSection = "conversation" | "portrait" | "memories" | "comparisons" | "model";

type Persona = {
  name: string;
  introduction: string;
  voice: string;
  thinking_style: string;
  values: string;
  boundaries: string;
  greeting: string;
  life_status: "living" | "legacy";
  consent: boolean;
};
type Expression = {
  feature: string;
  exact_examples: string[];
  use_when: string;
  avoid_when: string;
  relationship: string;
  frequency: string;
  language: string;
};
type Audience = "owner" | "third_party";
type StyleProposal = {
  audience: Audience;
  signal: string;
  revision: string;
  source_count: number;
  confidence: "low" | "moderate" | "high";
  occurrences: { source_id: string; start: number; end: number; text: string; context: string }[];
};
type Card = {
  id: string;
  kind: string;
  title: string;
  text: string;
  state: string;
  attribution: string;
  author: string;
  period: string;
  domain: string;
  expression?: Expression | null;
  style_proposal?: StyleProposal;
  source_id: string;
  supporting_claims?: string[];
};
type Turn = {
  id: string;
  question: string;
  answer: { text: string; kind: string; uncertainty: string };
  evidence: Card[];
  usage?: {
    provider?: string;
    model?: string;
    input_tokens?: number | null;
    output_tokens?: number | null;
    estimated_max_cost?: number | null;
  };
};
type Conversation = { id: string; title: string; turns: Turn[] };
type State = { revision: string; profile: Persona; cards: Card[]; conversations: Conversation[] };
type Packet = {
  id: string;
  digest: string;
  conversation_id: string;
  payload: { evidence: Card[]; question: string };
  system: string;
  provider: Provider;
  estimated_max_cost: number;
  token_upper_bound: number;
};
const kinds: Record<string, [string, string]> = {
  memory: ["Recuerdo", "Memory"],
  voice: ["Forma de expresarse", "Expression"],
  criterion: ["Criterio y decisiones", "Criteria and decisions"],
  chapter: ["Etapa de vida", "Life chapter"],
  person: ["Persona importante", "Important person"],
  word: ["Palabra propia", "Personal vocabulary"],
  wish: ["Deseo para el futuro", "Wish for the future"],
};
const styleLabels: Record<string, [string, string]> = {
  catchphrase: ["Muletilla o frase habitual", "Catchphrase"],
  turn_of_phrase: ["Giro", "Turn of phrase"],
  vocabulary: ["Vocabulario", "Vocabulary"],
  rhythm: ["Ritmo y estructura", "Rhythm and structure"],
  humor: ["Humor", "Humor"],
  register: ["Registro", "Register"],
  address: ["Forma de dirigirse a alguien", "Forms of address"],
  storytelling: ["Forma de contar historias", "Storytelling"],
  gesture: ["Gesto o manierismo descrito", "Described gesture or mannerism"],
};
const audienceLabels: Record<Audience, [string, string]> = {
  owner: ["Persona sola", "Person alone"],
  third_party: ["Terceros", "Third parties"],
};
const confidenceLabels: Record<StyleProposal["confidence"], [string, string]> = {
  low: ["Baja", "Low"],
  moderate: ["Moderada", "Moderate"],
  high: ["Alta", "High"],
};
const contextLabels: Record<string, [string, string]> = {
  general: ["General", "General"],
  casual: ["Informal", "Casual"],
  formal: ["Formal", "Formal"],
  technical: ["Técnico", "Technical"],
  intimate: ["Íntimo", "Intimate"],
};
const rhythmLabels: Record<string, [string, string]> = {
  short: ["Frases cortas", "Short sentences"],
  medium: ["Frases medianas", "Medium-length sentences"],
  long: ["Frases largas", "Long sentences"],
  connector: ["Conectores", "Connectors"],
};
const answerKinds: Record<string, [string, string]> = {
  reflection: ["Reflejo conversacional", "Conversational reflection"],
  documented_memory: ["Recuerdo documentado", "Documented memory"],
  simulated_advice: ["Consejo reconstruido", "Reconstructed advice"],
  prediction: ["Predicción, no certeza", "Prediction, not certainty"],
  simulated_analysis: ["Análisis reconstruido", "Reconstructed analysis"],
  unknown: ["Falta información", "Information missing"],
};
type Props = {
  api: API;
  section: ReflectionSection;
  setSection: (section: ReflectionSection) => void;
  openSavedSource: (id: string) => void;
  openReflectionCard: (id: string, fromTurnId: string, compareFromTurn?: boolean) => void;
  openComparisonReceipt: (id: string, location?: ComparisonLocation) => void;
  busy: boolean;
  act: (fn: () => Promise<void>) => Promise<void>;
  refreshArchive: () => Promise<unknown>;
  target: LinkedItem | null;
  clearTarget: () => void;
};

export function Reflection({
  api, busy, act, section, setSection, refreshArchive, target, clearTarget, openSavedSource, openReflectionCard, openComparisonReceipt,
}: Props) {
  const t = useText(),
    lang = useContext(Locale);
  const [data, setData] = useState<State | null>(null),
    [providers, setProviders] = useState<Provider[]>([]);
  const [providerId, setProviderId] = useState("");
  const [question, setQuestion] = useState(""),
    [mode, setMode] = useState("conversation"),
    [conversationId, setConversationId] = useState<string>();
  const [packet, setPacket] = useState<Packet | null>(null);
  const [preferredCard, setPreferredCard] = useState<Pick<Card, "id" | "title"> | null>(null);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyTurn, setHistoryTurn] = useState<string | null>(null);
  const historySearch = useRef<HTMLInputElement>(null);
  const reload = async () => {
    const state = await api<State>("/reflection");
    setData(state);
    const p = await api<{ providers: Provider[] }>("/providers");
    setProviders(p.providers);
    setProviderId((old) =>
      p.providers.some((x) => x.id === old) ? old : (p.providers[0]?.id ?? ""),
    );
  };
  useEffect(() => {
    void act(reload);
  }, []);
  // For the shared assistant panel: which section and conversation are open, the question being typed, and a quiet reload
  // when the assistant finishes a turn (no remount, so what the user typed stays).
  useEffect(() => {
    setView({ section, conversationId: conversationId ?? null });
  }, [section, conversationId]);
  useEffect(
    () => () => {
      setView({ section: null, conversationId: null });
    },
    [],
  );
  useEffect(() => onRefresh(reload), []);
  useEditorContext(() =>
    section === "conversation"
      ? editorSnapshot(
          "reflection-question",
          null,
          { question: "", mode: "conversation" },
          { question, mode, preferred_card_id: preferredCard?.id },
          conversationId
            ? { for_object: { kind: "conversation", object_id: conversationId } }
            : {},
        )
      : null,
  );
  useEffect(() => setPacket(null), [section]);
  const changeSection = (value: ReflectionSection) => {
    clearTarget();
    setSection(value);
    setPacket(null);
  };
  const selected = data?.conversations.find((c) => c.id === conversationId);
  const historyNeedle = searchText(historyQuery.trim());
  const history = (data?.conversations ?? []).map((conversation) => ({
    conversation,
    turn: historyNeedle ? conversation.turns.find((turn) =>
      searchText(turn.question).includes(historyNeedle) || searchText(turn.answer.text).includes(historyNeedle),
    ) : undefined,
  })).filter((item) => !historyNeedle || item.turn);
  useEffect(() => {
    if (!historyTurn) return;
    const turn = document.getElementById("reflection-turn-" + historyTurn);
    turn?.focus({ preventScroll: true });
    turn?.scrollIntoView({ block: "center" });
    setHistoryTurn(null);
  }, [historyTurn]);
  const dialogueTarget = target?.kind === "conversation" || target?.kind === "turn";
  const comparisonTarget = target?.kind === "comparison" ? target : null;
  const receiptSeparator = comparisonTarget?.id.lastIndexOf(".") ?? -1;
  const cardId = target?.kind === "card" ? target.id
    : receiptSeparator > 0 ? comparisonTarget?.id.slice(0, receiptSeparator) : undefined;
  const targetSection = target?.kind === "card" || comparisonTarget ? "memories"
    : dialogueTarget ? "conversation" : target ? "portrait" : null;
  const targetCard = cardId ? data?.cards.find((card) => card.id === cardId) : undefined;
  const [comparisonFilters, setComparisonFilters] = useState<ComparisonFilters>({ query: "", status: "", issuesOnly: false, archivedOnly: false });
  const [comparisonOrigin, setComparisonOrigin] = useState<string>();
  const [focusComparisonId, setFocusComparisonId] = useState<string>();
  const canReturnToComparisons = comparisonTarget?.local && comparisonTarget.id === comparisonOrigin;
  const confirmedCards = useMemo(() => new Set(data?.cards.filter((card) => card.state === "confirmed").map((card) => card.id)), [data?.cards]);
  const targetConversation = dialogueTarget && data?.profile.consent
    ? data.conversations.find((conversation) => target.kind === "turn"
      ? conversation.turns.some((turn) => turn.id === target.id)
      : conversation.id === target.id)
    : undefined;
  const targetTurn = target?.kind === "turn" ? targetConversation?.turns.find((turn) => turn.id === target.id) : undefined;
  const hasPortrait = target?.kind === "person" ? target.id === "owner"
    : target?.kind === "persona" && target.id === "1" && data?.revision !== "empty";
  const found = targetCard || targetConversation || hasPortrait;
  useEffect(() => {
    if (!target || !targetSection) return;
    setSection(targetSection);
    setPacket(null);
    if (dialogueTarget) {
      setConversationId(targetConversation?.id);
      setPreferredCard(null);
    }
  }, [target, targetSection, dialogueTarget, targetConversation?.id]);
  useEffect(() => {
    if (section === "conversation" && preferredCard) {
      document.getElementById("reflection-question")?.focus();
    }
  }, [section, preferredCard]);

  function discuss(card: Card) {
    changeSection("conversation");
    setConversationId(undefined);
    setPreferredCard({ id: card.id, title: card.title });
    setMode("archive");
    setQuestion(t("¿Qué recuerdo recoge esta ficha?", "What memory does this card capture?"));
  }
  const arrival = useFamilyArrival(
    target && !comparisonTarget && data && found && section === targetSection
      && (!targetTurn || selected?.id === targetConversation?.id) ? target : null,
    targetCard ? "reflection-card-" + targetCard.id
      : targetTurn ? "reflection-turn-" + targetTurn.id
        : targetConversation ? "reflection-dialogue" : "reflection-portrait",
    targetCard?.title ?? targetTurn?.question ?? targetConversation?.title ?? (data?.profile.name || t("Retrato", "Portrait")),
  );
  const suggestions: [string, string, string, string][] = [
    [
      "conversation",
      "Ante esta situación, ¿qué diría?",
      "In this situation, what would they say?",
      "",
    ],
    ["prediction", "¿Le gustaría esto?", "Would they like this?", ""],
    [
      "prediction",
      "¿Qué elegiría y por qué?",
      "What would they choose, and why?",
      "",
    ],
    ["anecdote", "Cuéntame una anécdota", "Tell me a story", ""],
  ];
  const titles: Record<ReflectionSection, string> = {
    conversation: data?.profile.name || t("Conversar", "Talk"),
    portrait: t("Retrato", "Portrait"),
    memories: t("Recuerdos y expresión", "Memories and expression"),
    comparisons: t("Comparaciones", "Comparisons"),
    model: t("Modelo", "Model"),
  };
  const above = (
    <>
      {arrival}
      {target && data && !found && <MissingFamilyItem back={clearTarget} />}
    </>
  );
  if (!data) return (
    <Frame title={titles[section]}>
      {above}
      <p className="d-none" role="status">{t("Abriendo el reflejo…", "Opening the reflection…")}</p>
    </Frame>
  );
  return (
    <>
          {section === "conversation" && (
            <Frame title={titles.conversation} flat tools={
              <>
                {selected && data.profile.consent && <CopyFamilyAddress key={selected.id} kind="conversation" id={selected.id} />}
                {data.conversations.length > 0 && (
                  <button type="button" className="h-btn h-btn-0 reflection-history-jump" onClick={() => historySearch.current?.focus()}>
                    {t("Ir al historial", "Go to conversation history")}
                  </button>
                )}
              </>
            }>
            {above}
            <div className="reflection-workspace">
              <section
                className="reflection-dialogue"
                id="reflection-dialogue"
                tabIndex={-1}
                aria-label={t("Conversación", "Conversation")}
              >
                {!data.profile.consent ? (
                  <div className="reflection-start">
                    <h2>{t("Falta el retrato", "The portrait is missing")}</h2>
                    <p>{t("Di a quién representa y autoriza las conversaciones.", "Say who it represents and authorise the conversations.")}</p>
                    <button
                      className="h-btn h-btn-1"
                      onClick={() => changeSection("portrait")}
                    >
                      {t("Preparar el retrato", "Prepare the portrait")}
                    </button>
                  </div>
                ) : (
                  <>
                    {!selected && (
                      <div className="reflection-start">
                        {data.profile.greeting && <p>{data.profile.greeting}</p>}
                        <div className="reflection-prompts">
                          {suggestions.map(([m, es, en]) => (
                            <button
                              type="button"
                              className="h-btn"
                              key={es}
                              disabled={busy}
                              onClick={() => {
                                setQuestion(t(es, en) + " ");
                                setMode(m);
                                setPacket(null);
                                document
                                  .getElementById("reflection-question")
                                  ?.focus();
                              }}
                            >
                              {t(es, en)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="reflection-turns" aria-live="polite">
                      {selected?.turns.map((turn) => (
                        <article className="reflection-turn" key={turn.id} id={"reflection-turn-" + turn.id} tabIndex={-1}>
                          <h3>{turn.question}</h3>
                          <span className="h-ins">
                            {t(
                              ...(answerKinds[turn.answer.kind] ??
                                answerKinds.reflection),
                            )}
                          </span>
                          <p className="reflection-answer">
                            <FamilyText text={turn.answer.text} />
                          </p>
                          {turn.answer.uncertainty && (
                            <p className="reflection-uncertainty">
                              <FamilyText text={turn.answer.uncertainty} />
                            </p>
                          )}
                          <button type="button" className="h-btn h-btn-0" disabled={busy} onClick={() =>
                            act(async () => {
                              const source = await api<{ id: string }>(
                                "/reflection/turns/" + encodeURIComponent(turn.id) + "/source", {},
                              );
                              await refreshArchive();
                              openSavedSource(source.id);
                            })
                          }>
                            {t("Guardar respuesta como fuente", "Save reply as a source")}
                          </button>
                          {turn.usage && Object.keys(turn.usage).length > 0 && (
                            <details className="reflection-usage">
                              <summary>{t("Modelo y uso de esta respuesta", "Model and usage for this reply")}</summary>
                              <div>{turn.usage.provider || t("Proveedor desconocido", "Unknown provider")}{turn.usage.model ? `, ${turn.usage.model}` : ""}</div>
                              <div>
                                {t("Tokens de entrada", "Input tokens")}: {turn.usage.input_tokens ?? "—"}
                                {", "}{t("salida", "output")}: {turn.usage.output_tokens ?? "—"}
                              </div>
                              {typeof turn.usage.estimated_max_cost === "number" && (
                                <div>{t("Techo estimado, no factura", "Estimated ceiling, not a bill")}: ${turn.usage.estimated_max_cost.toFixed(4)}</div>
                              )}
                            </details>
                          )}
                          {turn.evidence.length > 0 && (
                            <details>
                              <summary>
                                {t(
                                  "Ver los recuerdos que la sostienen",
                                  "See the supporting memories",
                                )}
                              </summary>
                              {turn.evidence.map((e) => (
                                <blockquote key={e.id}>
                                  <strong>
                                    {e.kind === "statement" ? e.title : (
                                      <a href={`#/card/${encodeURIComponent(e.id)}`} onClick={(event) => {
                                        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                                        event.preventDefault();
                                        openReflectionCard(e.id, turn.id);
                                      }}>{e.title}</a>
                                    )}
                                  </strong>
                                  <p><FamilyText text={e.text} /></p>
                                  <small>
                                    {t(
                                      ...(kindLabels[e.attribution] ?? [
                                        "Evidencia",
                                        "Evidence",
                                      ]),
                                    )}
                                  </small>
                                  {e.kind !== "statement" && confirmedCards.has(e.id) && (
                                    <div>
                                      <button type="button" className="h-btn h-btn-0" onClick={() => openReflectionCard(e.id, turn.id, true)}>
                                        {t("Comparar esta respuesta", "Compare this reply")}
                                      </button>
                                    </div>
                                  )}
                                </blockquote>
                              ))}
                            </details>
                          )}
                        </article>
                      ))}
                    </div>
                    <form
                      className="reflection-compose"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void act(async () =>
                          setPacket(
                            await api<Packet>("/reflection/preview", {
                              question,
                              mode,
                              provider_id: providerId,
                              conversation_id: conversationId,
                              preferred_card_id: preferredCard?.id,
                              language: lang,
                            }),
                          ),
                        );
                      }}
                    >
                      {preferredCard && (
                        <div className="button-row">
                          <span>{t("Ficha elegida", "Selected memory")}: {preferredCard.title}</span>
                          <button
                            type="button"
                            className="h-btn h-btn-0"
                            aria-label={t("Quitar ficha elegida", "Remove selected memory")}
                            onClick={() => {
                              setPreferredCard(null);
                              setPacket(null);
                            }}
                          >
                            <X size={16} />
                          </button>
                        </div>
                      )}
                      <label htmlFor="reflection-question">
                        {t(
                          "Tu situación o pregunta",
                          "Your situation or question",
                        )}
                      </label>
                      <textarea className="h-campo"
                        id="reflection-question"
                        value={question}
                        maxLength={4000}
                            rows={3}
                        required
                        disabled={busy}
                        onChange={(e) => {
                          setQuestion(e.target.value);
                          setPacket(null);
                        }}
                        placeholder={t(
                          "Describe el contexto y las opciones que tiene…",
                          "Describe the context and available choices…",
                        )}
                      />
                      <div className="reflection-form-grid">
                        <label>
                          {t("Tipo de conversación", "Conversation type")}
                          <select className="h-sel"
                            value={mode}
                            disabled={busy}
                            onChange={(e) => {
                              setMode(e.target.value);
                              setPacket(null);
                            }}
                          >
                            {[
                              [
                                "conversation",
                                "Qué diría",
                                "What they might say",
                              ],
                              [
                                "prediction",
                                "Gustos y elecciones",
                                "Tastes and choices",
                              ],
                              [
                                "analysis",
                                "Cómo lo analizaría",
                                "How they might analyse it",
                              ],
                              ["anecdote", "Anécdotas", "Anecdotes"],
                              ["advice", "Consejo", "Advice"],
                              [
                                "archive",
                                "Consultar recuerdos",
                                "Look up memories",
                              ],
                            ].map(([id, es, en]) => (
                              <option key={id} value={id}>
                                {t(es, en)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {t("Modelo elegido", "Selected model")}
                          <select className="h-sel"
                            required
                            value={providerId}
                            disabled={busy}
                            onChange={(e) => {
                              setProviderId(e.target.value);
                              setPacket(null);
                            }}
                          >
                            <option value="">
                              {t("Selecciona un modelo", "Choose a model")}
                            </option>
                            {providers.map((p) => (
                              <option
                                key={p.id}
                                value={p.id}
                                disabled={!p.enabled}
                              >
                                {p.name}, {p.local ? t("local", "local") : t("externo", "external")}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {!providers.length && (
                        <button
                          type="button"
                          className="h-btn"
                          onClick={() => changeSection("model")}
                        >
                          {t("Conectar un modelo", "Connect a model")}
                        </button>
                      )}
                      <button
                        className="h-btn h-btn-1"
                        disabled={busy || !question.trim() || !providerId}
                      >
                        {t("Revisar antes de enviar", "Review before sending")}
                      </button>
                    </form>
                    {packet && (
                      <section
                        className="reflection-preview"
                        aria-label={t(
                          "Revisión del envío",
                          "Review the message",
                        )}
                      >
                        <h3>
                          {t(
                            "Esto recibirá el modelo",
                            "What the model will receive",
                          )}
                        </h3>
                        {preferredCard && !packet.payload.evidence.some((item) => item.id === preferredCard.id) && (
                          <p role="status">{t("La ficha elegida no está incluida en esta vista previa.", "The selected memory is absent from this preview.")}</p>
                        )}
                        <p>
                          <strong>{packet.provider.name}</strong>, {packet.provider.model},{" "}
                          {packet.provider.local
                            ? t("en este equipo", "on this device")
                            : t("servicio externo", "external service")}
                        </p>
                        <p>
                          {t(
                            `${packet.payload.evidence.length} recuerdos o evidencias seleccionados.`,
                            `${packet.payload.evidence.length} selected memories or evidence items.`,
                          )}{" "}
                          {t(
                            "Límite estimado de coste:",
                            "Estimated cost ceiling:",
                          )}{" "}
                          ${packet.estimated_max_cost.toFixed(4)}
                        </p>
                        <details>
                          <summary>
                            {t(
                              "Ver el contenido exacto y las instrucciones",
                              "See the exact content and instructions",
                            )}
                          </summary>
                          <pre>{JSON.stringify(packet.payload, null, 2)}</pre>
                          <pre>{packet.system}</pre>
                        </details>
                        <div className="reflection-actions">
                          <button
                            className="h-btn h-btn-1"
                            disabled={busy}
                            onClick={() =>
                              void act(async () => {
                                const r = await api<{
                                  conversation_id: string;
                                }>("/reflection/send", {
                                  packet_id: packet.id,
                                  digest: packet.digest,
                                });
                                setConversationId(r.conversation_id);
                                setPacket(null);
                                setQuestion("");
                                await reload();
                              })
                            }
                          >
                            {busy
                              ? t("Generando respuesta…", "Generating answer…")
                              : t("Enviar y conversar", "Send and talk")}
                          </button>
                          <button
                            className="h-btn"
                            disabled={busy}
                            onClick={() => setPacket(null)}
                          >
                            {t("Cancelar envío", "Cancel message")}
                          </button>
                        </div>
                      </section>
                    )}
                  </>
                )}
              </section>
              <aside className="reflection-history">
                <div className="d-side-head"><h2>{t("Conversaciones", "Conversations")}</h2>
                <button
                  type="button"
                  className="h-btn h-btn-0"
                  disabled={busy}
                  onClick={() => {
                    setConversationId(undefined);
                    setPacket(null);
                    setQuestion("");
                    setPreferredCard(null);
                  }}
                >
                  <Plus size={15} />
                  {t("Nueva conversación", "New conversation")}
                </button></div>
                {!data.conversations.length && (
                  <p className="d-none">{t("Todavía no hay conversaciones.", "There are no conversations yet.")}</p>
                )}
                {data.conversations.length > 0 && (
                  <label className="reflection-history-search">
                    <span className="family-sr-only">{t("Buscar en preguntas y respuestas", "Search questions and answers")}</span>
                    <input className="h-campo" type="search" placeholder={t("Preguntas y respuestas", "Questions and answers")} ref={historySearch} value={historyQuery}
                      onChange={(event) => setHistoryQuery(event.target.value)} />
                  </label>
                )}
                {historyNeedle && !history.length && (
                  <p role="status">{t("No hay conversaciones que coincidan.", "No matching conversations.")}</p>
                )}
                {history.map(({ conversation: c, turn }) => (
                  <div className="reflection-history-row" key={c.id}>
                    <button
                      type="button"
                      className="h-fila"
                      aria-current={
                        conversationId === c.id ? "true" : undefined
                      }
                      disabled={busy}
                      onClick={() => {
                        clearTarget();
                        setConversationId(c.id);
                        setPreferredCard(null);
                        setPacket(null);
                        setHistoryTurn(turn?.id ?? null);
                      }}
                    >
                      <span>{c.title}</span>
                      {turn && turn.question !== c.title && <small>{turn.question}</small>}
                    </button>
                    <button
                      type="button"
                      className="h-btn h-btn-0 h-btn-i"
                      disabled={busy}
                      aria-label={
                        t("Eliminar conversación: ", "Delete conversation: ") +
                        c.title
                      }
                      onClick={() =>
                        void act(async () => {
                          await api(
                            "/reflection/conversations/" + c.id,
                            undefined,
                            "DELETE",
                          );
                          if (conversationId === c.id)
                            setConversationId(undefined);
                          setPacket(null);
                          await reload();
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </aside>
            </div>
            </Frame>
          )}
          {section === "portrait" && (
            <Portrait
              above={above}
              profile={data.profile}
              saved={data.revision !== "empty"}
              busy={busy}
              save={(changes) =>
                act(async () => {
                  // Only the fields the user changed travel, so an edit made meanwhile elsewhere survives.
                  await api("/reflection/persona", changes, "PATCH");
                  setConversationId(undefined);
                  setPacket(null);
                  await reload();
                })
              }
            />
          )}
          {section === "memories" && (
            <Memories
              above={above}
              cards={data.cards}
              discuss={discuss}
              targetCardId={targetCard?.id}
              returnTurnId={targetCard ? target?.fromTurnId : undefined}
              comparisonTurnId={targetCard && target?.compareFromTurn ? target.fromTurnId : undefined}
              comparisonTarget={comparisonTarget}
              backToComparisons={canReturnToComparisons ? () => {
                setFocusComparisonId(comparisonOrigin);
                changeSection("comparisons");
              } : undefined}
              clearTarget={clearTarget}
              api={api}
              busy={busy}
              act={act}
              reload={async () => {
                await reload();
                await refreshArchive();
              }}
            />
          )}
          {section === "model" && (
            <ModelSettings title={titles.model} api={api} busy={busy} act={act} changed={reload} />
          )}
          {section === "comparisons" && <ComparisonHistory title={titles.comparisons} above={above} api={api} filters={comparisonFilters}
            changeFilters={setComparisonFilters} focusId={focusComparisonId} onFocusRestored={() => setFocusComparisonId(undefined)}
            openReceipt={(id, location) => { setComparisonOrigin(id); openComparisonReceipt(id, location); }} />}
    </>
  );
}

/** A decision is kept as data; on its card it reads as what was chosen and why. */
function readable(text: string, t: (es: string, en: string) => string) {
  if (!text.startsWith("{")) return text;
  try {
    const kept = JSON.parse(text) as { situation?: string; options?: { id: string; label: string }[]; chosen?: string[]; reason?: string; considered?: string; exception?: string };
    if (!kept.situation || !Array.isArray(kept.options)) return text;
    const names = (ids: string[]) => kept.options!.filter((option) => ids.includes(option.id)).map((option) => option.label).join(", ");
    const chosen = names(kept.chosen ?? []);
    return [
      kept.situation,
      t("Opciones", "Options") + ": " + kept.options.map((option) => option.label).join(", "),
      t("Elección", "Choice") + ": " + (chosen || t("ninguna preferencia", "no preference")),
      kept.reason, kept.considered, kept.exception && t("Excepción", "Exception") + ": " + kept.exception,
    ].filter(Boolean).join("\n");
  } catch {
    return text;
  }
}

function Portrait({
  above,
  profile,
  saved,
  busy,
  save,
}: {
  above: ReactNode;
  profile: Persona;
  saved: boolean;
  busy: boolean;
  save: (changes: Partial<Persona>) => Promise<void>;
}) {
  const t = useText(),
    [value, setValue] = useState(profile),
    [base, setBase] = useState(profile);
  // The portrait was reloaded (for example after the assistant changed it): untouched fields follow it, typed ones stay.
  useEffect(() => {
    if (JSON.stringify(profile) === JSON.stringify(base)) return;
    setValue((current) => rebaseForm(base, profile, current));
    setBase(profile);
  }, [profile]);
  useEditorContext(() => editorSnapshot("persona-form", "persona", base, value));
  const fields: [keyof Persona, string, string, number][] = [
    ["name", "Nombre de la persona", "Person’s name", 100],
    [
      "introduction",
      "Quién es y qué quieres conservar",
      "Who they are and what you want to preserve",
      1200,
    ],
    [
      "voice",
      "Manera de expresarse: ritmo, humor, muletillas",
      "Expression: rhythm, humor, catchphrases",
      2000,
    ],
    [
      "thinking_style",
      "Cómo analiza, elige y cambia de opinión",
      "How they analyse, choose and change their mind",
      2000,
    ],
    ["values", "Lo que le importa", "What matters to them", 2000],
    [
      "boundaries",
      "Temas y límites que quiere respetar",
      "Topics and boundaries to respect",
      2000,
    ],
    [
      "greeting",
      "Presentación del espacio (opcional)",
      "Space introduction (optional)",
      500,
    ],
  ];
  return (
    <Frame title={t("Retrato", "Portrait")} tools={
      <>
        {saved && <CopyFamilyAddress kind="persona" id="1" />}
        <button type="submit" form="reflection-portrait" className="h-btn h-btn-1 d-last" disabled={busy}>
          {t("Guardar retrato", "Save portrait")}
        </button>
      </>
    }>
    {above}
    <form
      className="reflection-editor d-form"
      id="reflection-portrait"
      tabIndex={-1}
      onSubmit={(e) => {
        e.preventDefault();
        const changes = changedFields(base, value) as Partial<Persona>;
        if (Object.keys(changes).length) void save(changes);
      }}
    >
      <fieldset disabled={busy}>
        {fields.map(([key, es, en, max]) => (
          <label key={key}>
            {t(es, en)}
            {key === "name" ? (
              <input className="h-campo"
                value={String(value[key])}
                maxLength={max}
                onChange={(e) => setValue({ ...value, [key]: e.target.value })}
              />
            ) : (
              <textarea className="h-campo"
                value={String(value[key])}
                rows={key === "voice" ? 4 : 3}
                maxLength={max}
                onChange={(e) => setValue({ ...value, [key]: e.target.value })}
              />
            )}
          </label>
        ))}
        <label>
          {t("Etapa del reflejo", "Reflection stage")}
          <select className="h-sel"
            value={value.life_status}
            onChange={(e) =>
              setValue({
                ...value,
                life_status: e.target.value as Persona["life_status"],
              })
            }
          >
            <option value="living">
              {t("Preparación en vida", "Prepared during life")}
            </option>
            <option value="legacy">{t("Legado", "Legacy")}</option>
          </select>
        </label>
        <label className="reflection-check">
          <input className="h-cas"
            type="checkbox"
            checked={value.consent}
            onChange={(e) => setValue({ ...value, consent: e.target.checked })}
          />
          <span>
            {t(
              "Tengo autorización para preparar esta representación y habilitar conversaciones con los datos revisados.",
              "I have authorization to prepare this representation and enable conversations using reviewed data.",
            )}
          </span>
        </label>
        <p className="reflection-note">
          {t(
            "Guardar cambios retira las conversaciones anteriores.",
            "Saving changes removes the previous conversations.",
          )}
        </p>
      </fieldset>
    </form>
    </Frame>
  );
}

function Memories({
  above,
  cards,
  discuss,
  targetCardId,
  returnTurnId,
  comparisonTurnId,
  comparisonTarget,
  backToComparisons,
  clearTarget,
  api,
  busy,
  act,
  reload,
}: {
  above: ReactNode;
  cards: Card[];
  discuss: (card: Card) => void;
  targetCardId?: string;
  returnTurnId?: string;
  comparisonTurnId?: string;
  comparisonTarget: LinkedItem | null;
  backToComparisons?: () => void;
  clearTarget: () => void;
  api: API;
  busy: boolean;
  act: Props["act"];
  reload: () => Promise<void>;
}) {
  const t = useText(),
    lang = useContext(Locale),
    [adding, setAdding] = useState(false),
    [kind, setKind] = useState("memory"),
    [title, setTitle] = useState(""),
    [text, setText] = useState("");
  const [author, setAuthor] = useState(""),
    [attribution, setAttribution] = useState("owner_statement"),
    [period, setPeriod] = useState(""),
    [domain, setDomain] = useState("");
  const [feature, setFeature] = useState("catchphrase"),
    [examples, setExamples] = useState(""),
    [useWhen, setUseWhen] = useState(""),
    [avoidWhen, setAvoidWhen] = useState(""),
    [relationship, setRelationship] = useState(""),
    [frequency, setFrequency] = useState("unknown"),
    [expressionLanguage, setExpressionLanguage] = useState("");
  const [prompt, setPrompt] = useState<{
      kind: string;
      title: string;
      question: string;
    } | null>(null),
    [filter, setFilter] = useState("all"),
    [query, setQuery] = useState("");
  useEffect(() => {
    if (targetCardId) setFilter("all");
  }, [targetCardId]);
  const visibleCards = useMemo(() => {
    const needle = searchText(query.trim());
    return cards.filter((card) => {
      if (card.id === targetCardId) return true;
      if (filter !== "all" && card.kind !== filter) return false;
      return !needle || [card.title, card.text, card.author, card.domain].some((value) =>
        searchText(value ?? "").includes(needle),
      );
    });
  }, [cards, filter, query, targetCardId]);
  const [proposalAudience, setProposalAudience] = useState<Audience>("owner");
  const [proposalResult, setProposalResult] = useState<{ created: number; updated: number }>();
  useEditorContext(() => {
    if (!adding) return null;
    const draft: Record<string, unknown> = { kind, title, text, author, attribution, period, domain };
    const initial: Record<string, unknown> = {
      kind: prompt?.kind ?? "memory",
      title: prompt?.title ?? "",
      text: "",
      author: "",
      attribution: "owner_statement",
      period: "",
      domain: "",
    };
    if (kind === "voice") {
      Object.assign(draft, {
        feature, examples, use_when: useWhen, avoid_when: avoidWhen, relationship, frequency, language: expressionLanguage,
      });
      Object.assign(initial, {
        feature: "catchphrase", examples: "", use_when: "", avoid_when: "", relationship: "", frequency: "unknown", language: "",
      });
    }
    return editorSnapshot("card-new", null, initial, draft);
  });
  const open = () => {
    setAdding(true);
    setPrompt(null);
  };
  // The list on the left, one card on the right. Those already opened stay mounted: what was typed in them is kept.
  const [picked, setPicked] = useState<string>();
  useEffect(() => {
    if (targetCardId) setPicked(targetCardId);
  }, [targetCardId]);
  // A card just saved opens beside the list.
  const before = useRef<Set<string> | null>(null);
  const openSaved = () => {
    before.current = new Set(cards.map((card) => card.id));
  };
  useEffect(() => {
    const added = before.current && cards.find((card) => !before.current!.has(card.id));
    if (!added) return;
    before.current = null;
    setPicked(added.id);
  }, [cards]);
  const current = visibleCards.find((card) => card.id === (targetCardId ?? picked))?.id ?? visibleCards[0]?.id;
  // Only the cards that were opened: an archive can hold hundreds.
  const opened = useRef(new Set<string>());
  if (current) opened.current.add(current);
  const cardTitle = (card: Card) => card.style_proposal && card.expression
    ? t(...(styleLabels[card.expression.feature] ?? styleLabels.vocabulary)) : card.title;
  const guide = () => void act(async () => {
    const p = await api<{ kind: string; title: string; question: string }>("/reflection/interview?language=" + lang);
    setPrompt(p);
    setKind(p.kind);
    setTitle(p.title);
    setAdding(true);
  });
  return (
    <Frame title={t("Recuerdos y expresión", "Memories and expression")} detailLabel={t("Ficha abierta", "Open card")}
      detailOpen={!adding && Boolean(targetCardId ?? picked)}
      tools={
        <>
          <input className="h-campo d-grow" type="search" value={query} onChange={(event) => {
            setQuery(event.target.value);
            clearTarget();
          }}
            aria-label={t("Buscar recuerdos", "Search memories")}
            placeholder={t("Título, texto, autor o tema", "Title, text, author or topic")} />
          <select className="h-sel d-pick" aria-label={t("Tipo de ficha", "Card type")} value={filter} onChange={(event) => {
            setFilter(event.target.value);
            clearTarget();
          }}>
            <option value="all">{t("Todos los recuerdos", "All memories")}</option>
            {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{t(...label)}</option>)}
          </select>
          <button type="button" className="h-btn h-btn-1 d-last" disabled={busy} onClick={open}>
            <Plus size={16} />{t("Añadir recuerdo o expresión", "Add memory or expression")}
          </button>
        </>
      }
      detail={visibleCards.length > 0 && <>{visibleCards.filter((c) => opened.current.has(c.id)).map((c) => (
          <article className="reflection-memory" hidden={c.id !== current} key={c.id} id={"reflection-card-" + c.id} tabIndex={-1}>
            <div className="d-detail-bar return-to-claim">
              <button type="button" className="h-btn h-btn-0" onClick={() => {
                clearTarget();
                setPicked(undefined);
              }}><ArrowLeft size={16} />{t("Volver a las fichas", "Back to the cards")}</button>
            </div>
            <h2>{cardTitle(c)}</h2>
            <div className="d-meta">
              <Status state={c.state} />
              <span>{t(...(kinds[c.kind] ?? kinds.memory))}</span>
              <span>{t(...(kindLabels[c.attribution] ?? kindLabels.attributed))}</span>
            </div>
            <p className="reflection-answer"><FamilyText text={readable(c.text, t)} /></p>
            <CopyFamilyAddress kind="card" id={c.id} />
            {c.id === targetCardId && returnTurnId && (
              <a className="h-btn h-btn-0" href={`#/turn/${encodeURIComponent(returnTurnId)}`}>
                {t("Volver al turno", "Back to the turn")}
              </a>
            )}
            {c.source_id && (
              <a className="h-btn h-btn-0" href={`#/source/${encodeURIComponent(c.source_id)}`}>
                {t("Ver fuente original", "View original source")}
              </a>
            )}
            {c.state === "confirmed" && (
              <>
                <button type="button" className="h-btn" disabled={busy} onClick={() => discuss(c)}>
                  <MessageCircle size={16} />
                  {t("Conversar sobre esta ficha", "Discuss this memory")}
                </button>
                <FileFamilyItem api={api} id={c.id} kind="card" />
              </>
            )}
            {(c.state === "confirmed" || (c.id === targetCardId && comparisonTarget)) && (
              <CardComparisons api={api} cardId={c.id} initialReplyId={c.id === targetCardId ? comparisonTurnId : undefined}
                target={c.id === targetCardId ? comparisonTarget : null} historyOnly={c.state !== "confirmed"}
                backToComparisons={c.id === targetCardId ? backToComparisons : undefined} />
            )}
            {!!c.supporting_claims?.length && (
              <a className="h-btn h-btn-0" href={`#/claim/${encodeURIComponent(c.supporting_claims[0])}`}>
                {t("Ver afirmación de origen", "View supporting claim")}
              </a>
            )}
            {c.source_id && <RelatedSources api={api} sourceId={c.source_id} />}
            {c.style_proposal && (
              <p className="reflection-note">
                {t("Audiencia", "Audience")}: {t(...audienceLabels[c.style_proposal.audience])},{" "}
                {t("Fuentes", "Sources")}: {c.style_proposal.source_count},{" "}
                {t("Confianza", "Confidence")}: {t(...confidenceLabels[c.style_proposal.confidence])}
                {c.expression?.feature === "rhythm" && <>, {t(...(rhythmLabels[c.style_proposal.signal] ?? styleLabels.rhythm))}</>}
              </p>
            )}
            {c.expression && (
              <dl className="reflection-expression-meta">
                <div>
                  <dt>{t("Con quién", "With whom")}</dt>
                  <dd>
                    {c.expression.relationship ||
                      t("Sin especificar", "Unspecified")}
                  </dd>
                </div>
                <div>
                  <dt>{t("Cuándo", "When")}</dt>
                  <dd>
                    {c.expression.use_when ||
                      t("Sin especificar", "Unspecified")}
                  </dd>
                </div>
                <div>
                  <dt>{t("Evitar en", "Avoid when")}</dt>
                  <dd>
                    {c.expression.avoid_when ||
                      t("Sin especificar", "Unspecified")}
                  </dd>
                </div>
              </dl>
            )}
            <details className="reflection-review-details">
              <summary>
                {t(
                  "Revisar autor y detalles guardados",
                  "Review author and saved details",
                )}
              </summary>
              <dl className="reflection-expression-meta">
                <div>
                  <dt>{t("Autor", "Author")}</dt>
                  <dd>
                    {c.author === "owner"
                      ? t("La propia persona", "The person themselves")
                      : c.author}
                  </dd>
                </div>
                <div>
                  <dt>
                    {t(
                      "Época o fecha aproximada",
                      "Period or approximate date",
                    )}
                  </dt>
                  <dd>{c.period || t("Sin especificar", "Unspecified")}</dd>
                </div>
                <div>
                  <dt>{t("Contexto o tema", "Context or topic")}</dt>
                  <dd>{c.domain || t("Sin especificar", "Unspecified")}</dd>
                </div>
                {c.expression && (
                  <>
                    <div>
                      <dt>{t("Rasgo de expresión", "Expression feature")}</dt>
                      <dd>
                        {t(...(styleLabels[c.expression.feature] ?? styleLabels.vocabulary))}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Frecuencia observada", "Observed frequency")}</dt>
                      <dd>
                        {t(
                          ...(
                            {
                              unknown: ["No lo sé", "Unknown"],
                              rare: ["Rara vez", "Rarely"],
                              sometimes: ["A veces", "Sometimes"],
                              often: ["A menudo", "Often"],
                            } as Record<string, [string, string]>
                          )[c.expression.frequency],
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Idioma del ejemplo", "Example language")}</dt>
                      <dd>
                        {c.expression.language ||
                          t("Sin especificar", "Unspecified")}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {c.expression && (
                <div>
                  <strong>
                    {t("Fragmentos literales", "Verbatim excerpts")}
                  </strong>
                  {c.style_proposal ? (
                    <ol>
                      {c.style_proposal.occurrences.map((item) => (
                        <li key={[item.source_id, item.start, item.end].join(":")}>
                          <blockquote>{item.text}</blockquote>
                          <small>
                            {t("Fuente", "Source")} {item.source_id},{" "}
                            {t("Tramo", "Span")} {item.start}–{item.end},{" "}
                            {t(...(contextLabels[item.context] ?? contextLabels.general))}
                          </small>
                        </li>
                      ))}
                    </ol>
                  ) : c.expression.exact_examples.length ? (
                    c.expression.exact_examples.map((example, i) => (
                      <blockquote key={i}><FamilyText text={example} /></blockquote>
                    ))
                  ) : (
                    <p className="reflection-note">
                      {t(
                        "No se guardaron fragmentos literales.",
                        "No verbatim excerpts were saved.",
                      )}
                    </p>
                  )}
                </div>
              )}
            </details>
            <div className="reflection-actions">
              {c.state === "proposed" && (
                <>
                  <button
                    className="h-btn h-btn-1"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await api("/reflection/cards/" + c.id + "/review", {
                          state: "confirmed",
                          ...(c.style_proposal && { proposal_revision: c.style_proposal.revision }),
                        });
                        await reload();
                      })
                    }
                  >
                    {c.style_proposal
                      ? t("Confirmar para la ficha", "Approve for the persona sheet")
                      : t("Confirmar para el reflejo", "Confirm for the reflection")}
                  </button>
                  <button
                    className="h-btn"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await api("/reflection/cards/" + c.id + "/review", {
                          state: "rejected",
                        });
                        await reload();
                      })
                    }
                  >
                    {t("Rechazar", "Reject")}
                  </button>
                </>
              )}
              {c.state === "confirmed" && (
                <button
                  className="h-btn"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await api("/reflection/cards/" + c.id + "/review", {
                        state: "proposed",
                      });
                      await reload();
                    })
                  }
                >
                  {c.style_proposal
                    ? t("Devolver a revisión", "Return to review")
                    : t("Retirar del reflejo", "Withdraw from reflection")}
                </button>
              )}
              <button
                className="h-btn"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await api("/reflection/cards/" + c.id, undefined, "DELETE");
                    await reload();
                  })
                }
              >
                <Trash2 size={15} />
                {t("Eliminar ficha", "Delete entry")}
              </button>
            </div>
            <small className="d-note">
              {t("Retirar o eliminar la ficha borra las conversaciones que dependen de ella. La fuente se conserva.",
                "Withdrawing or deleting the card removes the conversations that depend on it. The source stays.")}
            </small>
          </article>
        ))}
</>}
    >
    {above}
    <div className="reflection-memories">
      <div className="d-strip">
        <label>
          {t("Audiencia", "Audience")}{" "}
          <select className="h-sel" value={proposalAudience} disabled={busy}
                  onChange={(event) => {
                    setProposalAudience(event.target.value as Audience);
                    setProposalResult(undefined);
                  }}>
            <option value="owner">{t(...audienceLabels.owner)}</option>
            <option value="third_party">{t(...audienceLabels.third_party)}</option>
          </select>
        </label>
        <button className="h-btn" disabled={busy} onClick={() => {
          void act(async () => {
            setProposalResult(undefined);
            const result = await api<{ created: number; updated: number }>(
              "/persona/proposals/" + proposalAudience, {},
            );
            setFilter("voice");
            await reload();
            setProposalResult(result);
          });
        }}>
          {t("Proponer rasgos de estilo", "Suggest style traits")}
        </button>
        {proposalResult && <span role="status">
          {proposalResult.created} {t("nuevas", "new")}, {proposalResult.updated} {t("actualizadas", "updated")}.
        </span>}
        <button type="button" className="h-btn d-last" disabled={busy} onClick={guide}>
          {t("Guiarme con una pregunta", "Guide me with a question")}
        </button>
      </div>
      {adding && (
        <form
          className="reflection-editor d-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await api("/reflection/cards", {
                kind,
                title,
                text,
                attribution,
                author:
                  author.trim() ||
                  (attribution === "owner_statement"
                    ? "owner"
                    : "attributed author"),
                period,
                domain,
                ...(kind === "voice"
                  ? {
                      expression: {
                        feature,
                        exact_examples: examples
                          .split("\n")
                          .filter((x) => x.trim()),
                        use_when: useWhen,
                        avoid_when: avoidWhen,
                        relationship,
                        frequency,
                        language: expressionLanguage,
                      },
                    }
                  : {}),
              });
              if (prompt)
                await api("/reflection/interview", {
                  kind: prompt.kind,
                  action: "answered",
                });
              setAdding(false);
              setPrompt(null);
              setTitle("");
              setText("");
              setExamples("");
              openSaved();
              await reload();
            });
          }}
        >
          {prompt && (
            <div className="reflection-interview">
              <h3>{prompt.title}</h3>
              <p>{prompt.question}</p>
              <button
                type="button"
                className="h-btn"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await api("/reflection/interview", {
                      kind: prompt.kind,
                      action: "skipped",
                    });
                    const p = await api<{
                      kind: string;
                      title: string;
                      question: string;
                    }>("/reflection/interview?language=" + lang);
                    setPrompt(p);
                    setTitle(p.title);
                    setKind(p.kind);
                  })
                }
              >
                {t("Otra pregunta", "Another question")}
              </button>
            </div>
          )}
          <fieldset disabled={busy}>
            <div className="reflection-form-grid">
              <label>
                {t("Tipo de recuerdo", "Memory type")}
                <select className="h-sel" value={kind} onChange={(e) => setKind(e.target.value)}>
                  {Object.entries(kinds).map(([id, label]) => (
                    <option key={id} value={id}>
                      {t(...label)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Título", "Title")}
                <input className="h-campo"
                  required
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
            </div>
            <label>
              {t(
                "Texto original o relato atribuido",
                "Original text or attributed account",
              )}
              <textarea className="h-campo"
                required
                rows={5}
                maxLength={12000}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <div className="reflection-form-grid">
              <label>
                {t("De dónde procede", "Where it comes from")}
                <select className="h-sel"
                  value={attribution}
                  onChange={(e) => setAttribution(e.target.value)}
                >
                  {Object.entries(kindLabels)
                    .filter(([id]) => id !== "fiction")
                    .map(([id, label]) => (
                      <option key={id} value={id}>
                        {t(...label)}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                {t("Autor", "Author")}
                <input className="h-campo"
                  value={author}
                  required={attribution !== "owner_statement"}
                  maxLength={100}
                  placeholder={
                    attribution === "owner_statement"
                      ? t("La propia persona", "The person themselves")
                      : t("Quién lo cuenta", "Who is telling it")
                  }
                  onChange={(e) => setAuthor(e.target.value)}
                />
              </label>
              <label>
                {t("Época o fecha aproximada", "Period or approximate date")}
                <input className="h-campo"
                  maxLength={120}
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                />
              </label>
              <label>
                {t("Contexto o tema", "Context or topic")}
                <input className="h-campo"
                  maxLength={100}
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                />
              </label>
            </div>
            {kind === "voice" && (
              <div className="reflection-expression">
                <h3>{t("Su forma de decirlo", "Their way of saying it")}</h3>
                <div className="reflection-form-grid">
                  <label>
                    {t("Rasgo de expresión", "Expression feature")}
                    <select className="h-sel"
                      value={feature}
                      onChange={(e) => setFeature(e.target.value)}
                    >
                      {[
                        [
                          "catchphrase",
                          "Muletilla o frase habitual",
                          "Catchphrase",
                        ],
                        ["vocabulary", "Vocabulario", "Vocabulary"],
                        [
                          "rhythm",
                          "Ritmo y estructura",
                          "Rhythm and structure",
                        ],
                        ["humor", "Humor", "Humor"],
                        [
                          "address",
                          "Forma de dirigirse a alguien",
                          "Forms of address",
                        ],
                        [
                          "storytelling",
                          "Forma de contar historias",
                          "Storytelling",
                        ],
                        [
                          "gesture",
                          "Gesto o manierismo descrito",
                          "Described gesture or mannerism",
                        ],
                      ].map(([id, es, en]) => (
                        <option key={id} value={id}>
                          {t(es, en)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Frecuencia observada", "Observed frequency")}
                    <select className="h-sel"
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value)}
                    >
                      {[
                        ["unknown", "No lo sé", "Unknown"],
                        ["rare", "Rara vez", "Rarely"],
                        ["sometimes", "A veces", "Sometimes"],
                        ["often", "A menudo", "Often"],
                      ].map(([id, es, en]) => (
                        <option key={id} value={id}>
                          {t(es, en)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  {t(
                    "Fragmentos literales, uno por línea (hasta 8)",
                    "Verbatim excerpts, one per line (up to 8)",
                  )}
                  <textarea className="h-campo"
                    rows={3}
                    maxLength={8000}
                    value={examples}
                    onChange={(e) => setExamples(e.target.value)}
                  />
                  <small>
                    {t(
                      "Cada fragmento debe aparecer exactamente en el texto original de arriba.",
                      "Each excerpt must appear exactly in the original text above.",
                    )}
                  </small>
                </label>
                <div className="reflection-form-grid">
                  <label>
                    {t("Cuándo lo usa", "When they use it")}
                    <textarea className="h-campo"
                      rows={2}
                      maxLength={1000}
                      value={useWhen}
                      onChange={(e) => setUseWhen(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("Cuándo no encaja", "When it would not fit")}
                    <textarea className="h-campo"
                      rows={2}
                      maxLength={1000}
                      value={avoidWhen}
                      onChange={(e) => setAvoidWhen(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("Con quién habla así", "Who they speak this way with")}
                    <input className="h-campo"
                      maxLength={200}
                      value={relationship}
                      onChange={(e) => setRelationship(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("Idioma del ejemplo", "Example language")}
                    <input className="h-campo"
                      maxLength={80}
                      value={expressionLanguage}
                      onChange={(e) => setExpressionLanguage(e.target.value)}
                    />
                  </label>
                </div>
              </div>
            )}
            <div className="reflection-actions">
              <button className="h-btn h-btn-1">
                {t("Guardar para revisar", "Save for review")}
              </button>
              <button
                type="button"
                className="h-btn"
                onClick={() => setAdding(false)}
              >
                {t("Cerrar formulario", "Close form")}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {!adding && <SpeechRhythm api={api} act={act} busy={busy} onSaved={async () => {
        setFilter("all");
        setQuery("");
        clearTarget();
        openSaved();
        await reload();
      }} />}
      {!cards.length && (
        <div className="h-vacio"><h2>{t("Todavía no hay recuerdos guardados.", "No memories saved yet.")}</h2></div>
      )}
      {cards.length > 0 && !visibleCards.length && (
        <p className="d-none" role="status">{t("No hay fichas que coincidan.", "No matching cards.")}</p>
      )}
      {visibleCards.map((card) => (
        <button type="button" key={card.id} className="d-row d-card-row" aria-pressed={card.id === current} onClick={() => {
          clearTarget();
          setAdding(false);
          setPicked(card.id);
        }}>
          <b>{cardTitle(card)}</b>
          <span className="d-from">{readable(card.text, t)}</span>
          <span className="d-kind">{t(...(kinds[card.kind] ?? kinds.memory))}</span>
          <Status state={card.state} />
        </button>
      ))}
    </div>
    </Frame>
  );
}
