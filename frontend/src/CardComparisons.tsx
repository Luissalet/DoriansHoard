import { useState } from "react";
import { API, useText } from "./shared";
import { openFamilyItem } from "./Family";

type Ref = { uri: string; revision: string; locator?: string };
type Reply = { id: string; ref: Ref; question: string; text: string; direct: boolean };
type Receipt = {
  request_id: string;
  status: "done" | "pending" | "failed";
  result?: Ref;
  retryable?: boolean;
  details?: { comparison?: { file: Ref }; chosen?: "left" | "right" | "tie"; reason?: string };
};
type Delivery = { operation: string; receipt: Receipt };
type Material = { card: Ref; examples: { source: Ref; excerpt: string }[]; replies: Reply[]; deliveries: Delivery[] };

export function CardComparisons({ api, cardId }: { api: API; cardId: string }) {
  const t = useText();
  const path = "/reflection/cards/" + encodeURIComponent(cardId);
  const [material, setMaterial] = useState<Material>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");
  const [project, setProject] = useState<Ref>({ uri: "", revision: "" });
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  const left = material?.replies.find((reply) => reply.id === leftId);
  const right = material?.replies.find((reply) => reply.id === rightId);

  async function load() {
    setLoading(true);
    setLoadError(false);
    try {
      setMaterial(await api<Material>(path + "/comparison-material"));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  async function deliver(endpoint: string, data: unknown) {
    setSending(true);
    setSendError(false);
    try {
      await api(endpoint, data);
      await load();
    } catch {
      setSendError(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <details className="family-sources" onToggle={(event) => {
      if (event.currentTarget.open && !loading) void load();
    }}>
      <summary>{t("Comparar respuestas", "Compare replies")}</summary>
      {loading && <p role="status">{t("Cargando ejemplos y respuestas…", "Loading examples and replies…")}</p>}
      {loadError && (
        <p role="alert">
          {t("No se pudo cargar el material.", "Could not load comparison material.")}{" "}
          <button type="button" className="text-button" onClick={load}>{t("Reintentar", "Retry")}</button>
        </p>
      )}
      {material && (
        <>
          <h4>{t("Ejemplos de estilo de la ficha", "Style examples from this card")}</h4>
          {material.examples.map((example, index) => <blockquote key={index}>{example.excerpt}</blockquote>)}
          <h4>{t("Respuestas con la misma fuente", "Replies citing the same source")}</h4>
          {material.replies.length < 2 && (
            <p role="status">{t("Aún faltan respuestas para formar un par.", "More replies are needed to make a pair.")}</p>
          )}
          {material.replies.length > 0 && (
            <div className="form-two">
              <ReplyPicker label={t("Respuesta A", "Reply A")} replies={material.replies}
                selected={left} excluded={rightId} choose={setLeftId} />
              <ReplyPicker label={t("Respuesta B", "Reply B")} replies={material.replies}
                selected={right} excluded={leftId} choose={setRightId} />
            </div>
          )}
          {left && right && (
            <form className="family-source-search" onSubmit={(event) => {
              event.preventDefault();
              void deliver(path + "/style-comparison", {
                project, left_id: left.id, right_id: right.id, prompt: prompt.trim() || left.question,
              });
            }}>
              <RefFields label={t("Proyecto Atlas", "Atlas project")} value={project} change={setProject} />
              <label>
                {t("Pregunta de comparación", "Comparison prompt")}
                <input value={prompt} placeholder={left.question} onChange={(event) => setPrompt(event.target.value)} />
              </label>
              <button type="submit" className="secondary small" disabled={sending}>
                {t("Comparar estilo en Hyde", "Compare style in Hyde")}
              </button>
            </form>
          )}
          {sending && <p role="status">{t("Enviando comparación…", "Sending comparison…")}</p>}
          {sendError && <p role="alert">{t("No se pudo preparar el envío.", "Could not prepare the delivery.")}</p>}
          {material.deliveries.length > 0 && (
            <section>
              <h4>{t("Comparaciones guardadas", "Saved comparisons")}</h4>
              <ul className="family-source-results">
                {material.deliveries.map(({ operation, receipt }) => (
                  <li key={operation + receipt.request_id}>
                    <ComparisonResult api={api} receipt={receipt} sending={sending}
                      retry={() => deliver(path + "/comparisons/" + encodeURIComponent(receipt.request_id) + "/resume", {})} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </details>
  );
}

function RefFields({ label, value, change }: { label: string; value: Ref; change: (value: Ref) => void }) {
  const t = useText();
  return (
    <fieldset className="form-two">
      <legend>{label}</legend>
      <label>{t("Dirección", "Address")}
        <input required value={value.uri} onChange={(event) => change({ ...value, uri: event.target.value })} />
      </label>
      <label>{t("Revisión", "Revision")}
        <input required value={value.revision} onChange={(event) => change({ ...value, revision: event.target.value })} />
      </label>
    </fieldset>
  );
}

function ComparisonResult({ api, receipt, sending, retry }: {
  api: API; receipt: Receipt; sending: boolean; retry: () => void;
}) {
  const t = useText();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  if (receipt.status !== "done") {
    const pending = receipt.status === "pending";
    return (
      <>
        <p role="status">{pending
          ? t("El destino está preparando la comparación.", "The destination is preparing the comparison.")
          : t("El destino no completó la comparación.", "The destination did not complete the comparison.")}</p>
        {(pending || receipt.retryable) && (
          <button type="button" className="secondary small" disabled={sending} onClick={retry}>
            {pending ? t("Consultar resultado", "Check result") : t("Reintentar envío", "Retry delivery")}
          </button>
        )}
      </>
    );
  }
  const destination = receipt.details?.comparison?.file ?? receipt.result;
  if (!destination) return null;
  const choices = { left: t("Respuesta A", "Reply A"), right: t("Respuesta B", "Reply B"), tie: t("Empate", "Tie") };
  const chosen = receipt.details?.chosen;
  return (
    <>
      {chosen && <p>{choices[chosen]} · {receipt.details?.reason}</p>}
      <button type="button" className="secondary small" disabled={opening} onClick={async () => {
        setOpening(true);
        setError(false);
        try {
          await openFamilyItem(api, destination.uri, destination.locator);
        } catch {
          setError(true);
        } finally {
          setOpening(false);
        }
      }}>{opening ? t("Abriendo…", "Opening…") : t("Abrir comparación", "Open comparison")}</button>
      <p className="muted">{t("Revisión", "Revision")} · {destination.revision}
        {destination.locator && ` · ${destination.locator}`}
      </p>
      {error && <p role="alert">{t("No se pudo abrir la comparación.", "Could not open the comparison.")}</p>}
    </>
  );
}

function ReplyPicker({ label, replies, selected, excluded, choose }: {
  label: string; replies: Reply[]; selected?: Reply; excluded: string; choose: (id: string) => void;
}) {
  const t = useText();
  return (
    <div>
      <label>
        {label}
        <select value={selected?.id ?? ""} onChange={(event) => choose(event.target.value)}>
          <option value="">{t("Elige una respuesta", "Choose a reply")}</option>
          {replies.map((reply) => (
            <option key={reply.id} value={reply.id} disabled={reply.id === excluded}>
              {reply.question.slice(0, 70)} · {reply.text.slice(0, 50)}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <>
          <p>{selected.text}</p>
          <p className="muted">{selected.direct ? t("Cita esta ficha", "Cites this card")
            : t("Cita otra ficha de la misma fuente", "Cites another item from the same source")}</p>
          <a className="text-button" href={`#/turn/${encodeURIComponent(selected.id)}`}>
            {t("Abrir turno", "Open turn")}
          </a>
        </>
      )}
    </div>
  );
}
