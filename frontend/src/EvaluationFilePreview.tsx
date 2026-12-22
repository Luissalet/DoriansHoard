import { useState } from "react";
import type { Ref } from "./CardComparisons";
import { API, useText } from "./shared";

const roles = ["input", "expected", "left_output", "right_output"] as const;
type FileRole = typeof roles[number];
type Preview = { ref: Ref } & ({ state: "ready"; text: string; truncated: boolean } | { state: "unavailable" });

export function EvaluationFilePreview({ api, path, caseKey, files }: {
  api: API; path: string; caseKey: string; files: Partial<Record<FileRole, Ref | null>>;
}) {
  const t = useText();
  const labels = {
    input: t("Entrada", "Input"), expected: t("Resultado esperado", "Expected output"),
    left_output: t("Salida A", "Output A"), right_output: t("Salida B", "Output B"),
  };
  const choices = roles.filter((role) => files[role]?.uri.startsWith("hoard://atlas/file/"));
  const [selected, setSelected] = useState<FileRole>();
  const [preview, setPreview] = useState<Preview>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  if (!choices.length) return null;
  const active = selected && choices.includes(selected) ? selected : choices[0];

  async function load(role: FileRole) {
    setSelected(role);
    setLoading(true);
    setError(false);
    setPreview(undefined);
    try {
      const query = new URLSearchParams({ case_key: caseKey, file_role: role });
      setPreview(await api<Preview>(path + "?" + query));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <details onToggle={(event) => {
      if (event.currentTarget.open && !loading) void load(active);
    }}>
      <summary>{t("Vista previa de archivos del caso", "Preview case files")}</summary>
      {choices.length > 1 && <label>
        {t("Archivo del caso", "Case file")}
        <select className="h-sel" value={active} disabled={loading} onChange={(event) => void load(event.target.value as FileRole)}>
          {choices.map((role) => <option key={role} value={role}>{labels[role]}</option>)}
        </select>
      </label>}
      {loading && <p role="status">{t("Cargando vista previa…", "Loading preview…")}</p>}
      {error && <div className="family-source-actions">
        <span role="alert">{t("No se pudo consultar Atlas.", "Could not reach Atlas.")}</span>
        <button type="button" className="h-btn" onClick={() => void load(active)}>
          {t("Reintentar", "Retry")}
        </button>
      </div>}
      {preview && <p className="muted">{labels[active]}, {t("Revisión", "Revision")} <code>{preview.ref.revision}</code></p>}
      {preview?.state === "unavailable" &&
        <p>{t("No hay vista previa para la revisión guardada.", "There is no preview for the saved revision.")}</p>}
      {preview?.state === "ready" && (
        <>
          {preview.truncated && <p>{t("La vista previa muestra el comienzo del archivo.", "The preview shows the beginning of the file.")}</p>}
          <pre className="evaluation-file-preview">{preview.text}</pre>
        </>
      )}
    </details>
  );
}
