import { useState } from "react";
import { API, useText } from "./shared";

type Ref = { uri: string; revision: string; locator?: string };
type Reply = { id: string; ref: Ref; question: string; text: string; direct: boolean };
type Material = { card: Ref; examples: { source: Ref; excerpt: string }[]; replies: Reply[] };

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
      if (event.currentTarget.open && !material && !loading && !loadError) void load();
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
        </>
      )}
    </details>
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
