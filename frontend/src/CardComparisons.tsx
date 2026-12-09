import { useState } from "react";
import { API, useText } from "./shared";
import { openFamilyItem } from "./Family";

type Ref = { uri: string; revision: string; locator?: string };
type Reply = { id: string; ref: Ref; question: string; text: string; direct: boolean };
type Receipt = {
  request_id: string;
  status: "done" | "pending" | "failed";
  result?: Ref;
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
          {material.deliveries.length > 0 && (
            <section>
              <h4>{t("Comparaciones guardadas", "Saved comparisons")}</h4>
              <ul className="family-source-results">
                {material.deliveries.map(({ receipt }) => (
                  <li key={receipt.request_id}><ComparisonResult api={api} receipt={receipt} /></li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </details>
  );
}

function ComparisonResult({ api, receipt }: { api: API; receipt: Receipt }) {
  const t = useText();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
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
