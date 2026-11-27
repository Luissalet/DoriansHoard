import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { type API, type Source, useText } from "./shared";
import { type Span, sourceSpan } from "./persona-span";
import "./persona-sheet.css";

type Audience = "owner" | "third_party";
const origins = {
  owner_text: ["Texto propio", "Own text"],
  owner_message: ["Mensaje propio", "Own message"],
  owner_microphone: ["Mi pista de micrófono", "My microphone track"],
} as const;
type Origin = keyof typeof origins;
type Grant = { source_id: string; origin: Origin };
const actions = {
  authorized: ["Autorizado", "Authorised"],
  replaced: ["Permiso sustituido", "Permission replaced"],
  revoked: ["Revocado", "Revoked"],
} as const;
type GrantEvent = { source_id: string; action: keyof typeof actions; created_at: string };
type Permissions = { sources: Grant[]; events: GrantEvent[] };

const kinds = {
  criterion: ["Criterio", "Criterion"],
  taste: ["Gusto", "Preference"],
  decision: ["Decisión", "Decision"],
} as const;
const styleFeatures = {
  catchphrase: ["Muletilla", "Catchphrase"],
  turn_of_phrase: ["Giro", "Turn of phrase"],
  vocabulary: ["Vocabulario", "Vocabulary"],
  rhythm: ["Ritmo", "Rhythm"],
  humor: ["Humor", "Humour"],
  register: ["Registro", "Register"],
  address: ["Forma de dirigirse", "Form of address"],
  storytelling: ["Forma de narrar", "Storytelling"],
  gesture: ["Gesto", "Gesture"],
} as const;
const contexts = {
  general: ["General", "General"],
  casual: ["Informal", "Casual"],
  formal: ["Formal", "Formal"],
  technical: ["Técnico", "Technical"],
  intimate: ["Íntimo", "Intimate"],
} as const;
const frequencies = {
  unknown: ["Desconocida", "Unknown"],
  rare: ["Rara", "Rare"],
  sometimes: ["A veces", "Sometimes"],
  often: ["Frecuente", "Often"],
} as const;

type Trait = {
  id: string;
  confidence: "moderate" | "high";
  evidence: (Grant & { card_id: string })[];
} & (
  | { kind: keyof typeof kinds; text: string }
  | {
      kind: "verbal_style";
      feature: keyof typeof styleFeatures;
      context: keyof typeof contexts;
      frequency: keyof typeof frequencies;
      examples: { source_id: string; text: string }[];
    }
);
type Sheet = {
  schema_version: 1;
  status: "active" | "disabled";
  version: number;
  disclose_digital_double: boolean;
  traits: Trait[];
};
type Snapshot = { sheet: Sheet; permissions: Permissions };
type Permission = { origin: Origin; spans: Span[] };
type WriteState = {
  revision: number;
  phase: "idle" | "pending" | "saved" | "revoked" | "save_error" | "revoke_error";
};
const idleWrite: WriteState = { revision: 0, phase: "idle" };

function label(t: ReturnType<typeof useText>, [es, en]: readonly [string, string]) {
  return t(es, en);
}

// A write can outlive the audience view or an archive switch. Keep its state in
// the workspace and invalidate only the archive and audience it changed.
export function usePersonaPermissionWrites(api: API, space: string) {
  const [writes, setWrites] = useState<Partial<Record<string, WriteState>>>({});
  const pending = useRef(new Set<string>());
  const key = (audience: Audience) => space + "/" + audience;

  async function change(audience: Audience, id: string, permission?: Permission) {
    const scope = key(audience);
    if (pending.current.has(scope)) return false;
    pending.current.add(scope);
    setWrites((previous) => ({
      ...previous,
      [scope]: { revision: previous[scope]?.revision ?? 0, phase: "pending" },
    }));

    const path = "/persona/sources/" + audience + "/" + encodeURIComponent(id);
    let phase: WriteState["phase"];
    try {
      if (permission) {
        await api(path, { ...permission, owner_authored: true }, "PUT");
        phase = "saved";
      } else {
        await api(path, undefined, "DELETE");
        phase = "revoked";
      }
    } catch {
      phase = permission ? "save_error" : "revoke_error";
    }
    pending.current.delete(scope);
    setWrites((previous) => ({
      ...previous,
      [scope]: { revision: (previous[scope]?.revision ?? 0) + 1, phase },
    }));
    return phase === "saved" || phase === "revoked";
  }

  return { current: (audience: Audience) => writes[key(audience)] ?? idleWrite, change };
}

type PermissionWrites = ReturnType<typeof usePersonaPermissionWrites>;

function SourceEditor({
  source,
  current,
  canSave,
  busy,
  save,
}: {
  source: Source;
  current?: Grant;
  canSave: boolean;
  busy: boolean;
  save: (origin: Origin, spans: Span[]) => void;
}) {
  const t = useText();
  const [origin, setOrigin] = useState<Origin>(current?.origin ?? "owner_text");
  const [selection, setSelection] = useState<Span | null>(null);
  const [spans, setSpans] = useState<Span[]>([]);
  const [confirmed, setConfirmed] = useState(false);

  const characters = useMemo(() => Array.from(source.text), [source.text]);
  const excerpt = ({ start, end }: Span) => characters.slice(start, end).join("");
  const canAdd = Boolean(selection && spans.length < 50 && excerpt(selection).trim() &&
    !spans.some(({ start, end }) => start === selection.start && end === selection.end));

  function mark() {
    if (!selection || !canAdd) return;
    setSpans([...spans, selection].sort((a, b) => a.start - b.start || a.end - b.end));
    setConfirmed(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (spans.length && confirmed && canSave && !busy) save(origin, spans);
  }

  return (
    <form className="persona-editor" onSubmit={submit} aria-label={t("Autorizar tramos", "Authorise excerpts")}>
      <label htmlFor="persona-source-text">{t("Texto de la fuente", "Source text")}</label>
      <p id="persona-selection-help" className="muted">
        {t(
          "Marca el texto con el ratón, con los controles táctiles o con Mayús y las flechas. Añade cada tramo por separado.",
          "Select text with the mouse, touch handles, or Shift and the arrow keys. Add each excerpt separately.",
        )}
      </p>
      <textarea
        id="persona-source-text"
        readOnly
        rows={6}
        value={source.text}
        aria-describedby="persona-selection-help"
        onSelect={(event) => {
          const { selectionStart, selectionEnd } = event.currentTarget;
          setSelection(sourceSpan(source.text, selectionStart, selectionEnd));
        }}
      />
      <button className="secondary" type="button" disabled={!canAdd || busy} onClick={mark}>
        {t("Añadir tramo marcado", "Add selected excerpt")}
      </button>
      <p className="muted" aria-live="polite">
        {t("Tramos marcados", "Selected excerpts")} · {spans.length} / 50
      </p>
      {spans.length > 0 && (
        <ol className="persona-excerpts">
          {spans.map((span, index) => (
            <li key={span.start + "-" + span.end}>
              <q>{excerpt(span)}</q>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                aria-label={t("Quitar tramo ", "Remove excerpt ") + (index + 1)}
                onClick={() => {
                  setSpans(spans.filter((item) => item !== span));
                  setConfirmed(false);
                }}
              >
                {t("Quitar", "Remove")}
              </button>
            </li>
          ))}
        </ol>
      )}
      <label>
        {t("Origen de mis palabras", "Origin of my words")}
        <select
          value={origin}
          disabled={busy}
          onChange={(event) => {
            setOrigin(event.target.value as Origin);
            setConfirmed(false);
          }}
        >
          {(Object.keys(origins) as Origin[]).map((value) => (
            <option key={value} value={value}>{label(t, origins[value])}</option>
          ))}
        </select>
      </label>
      {origin === "owner_microphone" && (
        <p className="muted">
          {t(
            "En una transcripción de varias personas, marca solo fragmentos de tu pista de micrófono.",
            "In a transcript with multiple speakers, select only excerpts from your microphone track.",
          )}
        </p>
      )}
      <label className="persona-attestation">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy || spans.length === 0}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        {t("Confirmo que cada tramo contiene mis propias palabras.", "I confirm that each excerpt contains my own words.")}
      </label>
      {current && (
        <p className="muted">
          {t("La nueva selección sustituye los tramos del permiso vigente.", "The new selection replaces the excerpts in the existing permission.")}
        </p>
      )}
      <button className="primary" disabled={!spans.length || !confirmed || !canSave || busy}>
        {current ? t("Sustituir permiso", "Replace permission") : t("Guardar permiso", "Save permission")}
      </button>
    </form>
  );
}

function SheetTraits({ traits, titles }: { traits: Trait[]; titles: Map<string, string> }) {
  const t = useText();
  return (
    <ul className="persona-traits">
      {traits.map((trait) => (
        <li key={trait.id} className="persona-trait">
          <div>
            <h3>{trait.kind === "verbal_style"
              ? t("Estilo verbal", "Verbal style") + " · " + label(t, styleFeatures[trait.feature])
              : label(t, kinds[trait.kind])}</h3>
            {trait.kind === "verbal_style" ? (
              <>
                <p className="persona-meta">
                  {t("Contexto", "Context")} · {label(t, contexts[trait.context])}
                  {" / "}{t("Frecuencia", "Frequency")} · {label(t, frequencies[trait.frequency])}
                </p>
                {trait.examples.map((example, index) => (
                  <blockquote key={example.source_id + "-" + index}>
                    {example.text}
                    <footer>{titles.get(example.source_id) ?? example.source_id}</footer>
                  </blockquote>
                ))}
              </>
            ) : <p className="persona-exact">{trait.text}</p>}
            <p className="persona-meta">
              {t("Confianza", "Confidence")} · {trait.confidence === "high" ? t("Alta", "High") : t("Moderada", "Moderate")}
            </p>
          </div>
          <div className="persona-evidence">
            <h4>{t("Evidencia", "Evidence")}</h4>
            <ul>
              {trait.evidence.map((item) => (
                <li key={item.source_id + "-" + item.card_id}>
                  <span>{titles.get(item.source_id) ?? item.source_id}</span>
                  <small>{label(t, origins[item.origin])}</small>
                  <small>{t("Fuente", "Source")} {item.source_id}</small>
                  <small>{t("Ficha revisada", "Reviewed entry")} {item.card_id}</small>
                </li>
              ))}
            </ul>
          </div>
        </li>
      ))}
    </ul>
  );
}

function AudienceView({
  api, audience, sources, openPortrait, writes,
}: {
  api: API;
  audience: Audience;
  sources: Source[];
  openPortrait: () => void;
  writes: PermissionWrites;
}) {
  const t = useText();
  const { phase, revision } = writes.current(audience);
  const busy = phase === "pending";
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{ snapshot: Snapshot | null; revision: number; retry: number } | null>(null);
  const view = !busy && loaded?.revision === revision && loaded.retry === retry ? loaded : null;
  const snapshot = view?.snapshot ?? null;
  const loadError = view !== null && snapshot === null;
  const [sourceId, setSourceId] = useState("");
  const source = sources.find((item) => item.id === sourceId);
  const permissionsHeading = useRef<HTMLHeadingElement>(null);
  const owns = new Map<string, Grant>(snapshot?.permissions.sources.map((grant) => [grant.source_id, grant]));
  const titles = new Map(sources.map((item) => [item.id, item.title]));
  useEffect(() => {
    if (busy) return;
    let live = true;
    Promise.all([
      api<Sheet>("/persona/sheets/" + audience),
      api<Permissions>("/persona/sources/" + audience),
    ]).then(([sheet, permissions]) => {
      if (live) setLoaded({ snapshot: { sheet, permissions }, revision, retry });
    }).catch(() => {
      if (live) setLoaded({ snapshot: null, revision, retry });
    });
    return () => { live = false; };
  }, [api, audience, busy, revision, retry]);

  async function changePermission(id: string, permission?: Permission) {
    if (!snapshot || busy) return;
    if (await writes.change(audience, id, permission)) {
      if (sourceId === id) setSourceId("");
      permissionsHeading.current?.focus();
    }
  }

  return (
    <>
      <div className="persona-messages" aria-live="polite">
        {(phase === "saved" || phase === "revoked") && <p className="alert success">{phase === "saved"
          ? t("Permiso guardado para esta audiencia.", "Permission saved for this audience.")
          : t("Permiso revocado para esta audiencia.", "Permission revoked for this audience.")}</p>}
      </div>
      {(phase === "save_error" || phase === "revoke_error") && (
        <p className="alert error" role="alert">{phase === "save_error"
          ? t("No se pudo confirmar el permiso. Comprueba el estado y vuelve a guardar.", "Could not confirm the permission. Check its status and save again.")
          : t("No se pudo confirmar la revocación. Comprueba el estado y vuelve a intentarlo.", "Could not confirm revocation. Check its status and try again.")}</p>
      )}
      {loadError && (
        <div className="alert error" role="alert">
          <p>{t("No se pudo cargar esta audiencia.", "Could not load this audience.")}</p>
          <button className="secondary" onClick={() => setRetry((value) => value + 1)}>{t("Reintentar", "Retry")}</button>
        </div>
      )}
      <div className="persona-layout">
        <section className="surface persona-sources" aria-labelledby="persona-sources-heading">
          <h2 id="persona-sources-heading">{t("Fuentes propias", "Own sources")}</h2>
          {!sources.length ? (
            <p className="muted">{t(
              "Para autorizar tramos, añade primero una declaración propia desde Fuentes.",
              "To authorise excerpts, first add an own statement from Sources.",
            )}</p>
          ) : (
            <ul className="persona-source-list" aria-label={t("Fuentes para autorizar", "Sources to authorise")}>
              {sources.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={sourceId === item.id}
                    disabled={busy || !snapshot}
                    onClick={() => setSourceId(item.id)}
                  >
                    <span>{item.title}</span>
                    {owns.has(item.id) && <small>{t("Con permiso", "Authorised")}</small>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {source ? (
            <SourceEditor
              key={source.id + "-" + source.digest}
              source={source}
              current={owns.get(source.id)}
              canSave={snapshot !== null}
              busy={busy}
              save={(origin, spans) => void changePermission(source.id, { origin, spans })}
            />
          ) : sources.length > 0 && (
            <p className="muted">{t("Elige una fuente para leerla y marcar tramos.", "Choose a source to read and select excerpts.")}</p>
          )}
          <div className="persona-permissions">
            <h3 tabIndex={-1} ref={permissionsHeading}>{t("Permisos de esta audiencia", "Permissions for this audience")}</h3>
            {!snapshot ? null : snapshot.permissions.sources.length === 0 ? (
              <p className="muted">{t("Ninguna fuente tiene permiso.", "No sources are authorised.")}</p>
            ) : (
              <ul>
                {snapshot.permissions.sources.map((grant) => (
                  <li key={grant.source_id}>
                    <span>
                      {titles.get(grant.source_id) ?? grant.source_id}
                      <small>{label(t, origins[grant.origin])}</small>
                    </span>
                    <button
                      className="danger text-button"
                      disabled={busy}
                      aria-label={t("Revocar permiso de ", "Revoke permission for ") + (titles.get(grant.source_id) ?? grant.source_id)}
                      onClick={() => void changePermission(grant.source_id)}
                    >
                      {t("Revocar", "Revoke")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        <div className="persona-results">
          <section className="surface persona-result" aria-labelledby="persona-result-heading" aria-busy={busy || (!snapshot && !loadError)}>
            <div className="persona-result-heading">
              <h2 id="persona-result-heading">{audience === "owner" ? t("Ficha para mí", "Sheet for me") : t("Ficha para terceros", "Sheet for others")}</h2>
              {!busy && snapshot && <p className="persona-meta">{t("Versión", "Version")} {snapshot.sheet.version}</p>}
            </div>
            {busy || (!snapshot && !loadError) ? (
              <p className="muted" role="status">{t("Actualizando la ficha…", "Updating the sheet…")}</p>
            ) : snapshot && (
              <>
                {snapshot.sheet.disclose_digital_double && (
                  <p className="persona-disclosure">{t(
                    "Al usar esta vista, el doble digital debe identificarse ante terceros.",
                    "When using this view, the digital double must identify itself to others.",
                  )}</p>
                )}
                {snapshot.sheet.status === "disabled" ? (
                  <>
                    <p>{t("La ficha se activa con el consentimiento del retrato, en El reflejo.", "The sheet is enabled by portrait consent in The reflection.")}</p>
                    <button className="secondary" onClick={openPortrait}>{t("Abrir El reflejo", "Open The reflection")}</button>
                  </>
                ) : snapshot.sheet.traits.length ? (
                  <SheetTraits traits={snapshot.sheet.traits} titles={titles} />
                ) : (
                  <p className="muted">{t(
                    "La ficha está vacía. Autoriza los tramos que contienen fichas revisadas para esta audiencia.",
                    "The sheet is empty. Authorise excerpts containing entries reviewed for this audience.",
                  )}</p>
                )}
              </>
            )}
          </section>
          <section className="surface persona-history" aria-labelledby="persona-history-heading">
            <h2 id="persona-history-heading">{t("Historial de permisos", "Permission history")}</h2>
            {snapshot && (snapshot.permissions.events.length ? (
              <ol>
                {snapshot.permissions.events.map((event, index) => (
                  <li key={event.source_id + "-" + event.created_at + "-" + index}>
                    <strong>{label(t, actions[event.action])}</strong>
                    <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString(t("es-ES", "en-GB"))}</time>
                    <small>{t("Fuente", "Source")} {event.source_id}</small>
                  </li>
                ))}
              </ol>
            ) : <p className="muted">{t("Aún no hay cambios de permisos.", "There are no permission changes yet.")}</p>)}
          </section>
        </div>
      </div>
    </>
  );
}

export function PersonaSheet({
  api, sources, openPortrait, writes,
}: {
  api: API;
  sources: Source[];
  openPortrait: () => void;
  writes: PermissionWrites;
}) {
  const t = useText();
  const [audience, setAudience] = useState<Audience>("owner");
  return (
    <>
      <div className="page-heading compact persona-heading">
        <div>
          <h1>{t("Ficha de persona", "Persona sheet")}</h1>
          <p>{t(
            "Autoriza tus palabras y revisa qué rasgos y evidencias verá cada audiencia.",
            "Authorise your own words and review which traits and evidence each audience will see.",
          )}</p>
        </div>
        <label>
          {t("Audiencia", "Audience")}
          <select value={audience} onChange={(event) => setAudience(event.target.value as Audience)}>
            <option value="owner">{t("Solo para mí", "Only for me")}</option>
            <option value="third_party">{t("Terceros", "Others")}</option>
          </select>
        </label>
      </div>
      <AudienceView
        key={audience}
        api={api}
        audience={audience}
        sources={sources.filter((source) => source.kind === "owner_statement" && source.author === "owner")}
        openPortrait={openPortrait}
        writes={writes}
      />
    </>
  );
}
