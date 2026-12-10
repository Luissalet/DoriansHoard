import { type ReactNode, useState } from "react";
import { comparisonHref } from "./open-uri";
import { API, useText } from "./shared";

type Outcome = { left: boolean | null; right: boolean | null };
type PreviousEvaluation = { id: string; request_id: string; common_cases: number; archive_uri?: string };
type Progress = {
  id: string; total_cases: number; changed_cases: number;
  matches: PreviousEvaluation[]; baseline: PreviousEvaluation | null;
  cases: { key: string; before: Outcome; after: Outcome }[];
};

export function EvaluationProgress({ api, path, renderArchive }: {
  api: API; path: string; renderArchive: (baseline: PreviousEvaluation) => ReactNode;
}) {
  const t = useText();
  const [progress, setProgress] = useState<Progress>();
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [changesOnly, setChangesOnly] = useState(false);

  async function load(requestId = "") {
    setSelected(requestId);
    setLoading(true);
    setError(false);
    try {
      const result = await api<Progress>(path +
        (requestId ? "?previous_request_id=" + encodeURIComponent(requestId) : ""));
      setProgress(result);
      setSelected(result.baseline?.request_id ?? "");
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <details onToggle={(event) => {
      if (event.currentTarget.open && !loading) void load(selected);
    }}>
      <summary>{t("Comparar con una evaluación anterior", "Compare with an earlier evaluation")}</summary>
      {progress && progress.matches.length > 1 && (
        <label>
          {t("Evaluación anterior", "Earlier evaluation")}
          <select disabled={loading} value={selected} onChange={(event) => void load(event.target.value)}>
            {progress.matches.map((item, index) => (
              <option key={item.request_id} value={item.request_id}>
                {t("Evaluación", "Evaluation")} {index + 1} · {item.common_cases} {t("casos en común", "matching cases")}
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && <p role="status">{t("Buscando evaluaciones anteriores…", "Looking for earlier evaluations…")}</p>}
      {error && <div className="family-source-actions">
        <span role="alert">{t("No se pudo comparar la evaluación.", "Could not compare the evaluation.")}</span>
        <button type="button" className="secondary small" onClick={() => void load(selected)} disabled={loading}>
          {t("Reintentar", "Retry")}
        </button>
      </div>}
      {!loading && !error && progress && (progress.baseline ? (
        <>
          {renderArchive(progress.baseline)}
          <EvaluationChanges progress={progress} baseline={progress.baseline}
            changesOnly={changesOnly} toggleChanges={() => setChangesOnly((current) => !current)} />
        </>
      ) : <p>{t("No hay una evaluación anterior con los mismos procedimientos, criterios y algún caso en común.",
        "There is no earlier evaluation with the same procedures, criteria and a matching case.")}</p>)}
    </details>
  );
}

function EvaluationChanges({ progress, baseline, changesOnly, toggleChanges }: {
  progress: Progress; baseline: PreviousEvaluation; changesOnly: boolean; toggleChanges: () => void;
}) {
  const t = useText();
  const label = (passed: boolean | null) => passed === true ? t("cumple", "passes")
    : passed === false ? t("no cumple", "fails") : t("sin resultado", "no result");
  const outcomes = ({ left, right }: Outcome) => <>A {label(left)} · B {label(right)}</>;
  const cases = changesOnly ? progress.cases.filter(({ before, after }) =>
    before.left !== after.left || before.right !== after.right
  ) : progress.cases;
  return (
    <>
      <p role="status">{t("Casos comparables", "Comparable cases")} {progress.cases.length} {t("de", "of")} {progress.total_cases}
        {" · "}{t("Casos con cambios", "Cases that changed")} {progress.changed_cases}</p>
      <div className="family-source-actions">
        <a className="text-button" href={comparisonHref(baseline.id)}>{t("Abrir evaluación anterior", "Open earlier evaluation")}</a>
        <button type="button" className="text-button" aria-pressed={changesOnly} onClick={toggleChanges}>
          {t("Solo cambios", "Changes only")}
        </button>
      </div>
      {!cases.length && <p role="status">{t("No hay cambios entre las dos evaluaciones en los casos comparados.",
        "No outcomes changed between the two evaluations.")}</p>}
      {cases.length > 0 && <ul className="family-source-results">
        {cases.map(({ key, before, after }) => (
          <li key={key}>
            <strong>{key}</strong>
            <div className="form-two">
              <div>
                <p>{t("Antes", "Before")} · {outcomes(before)}</p>
                <a className="text-button" href={comparisonHref(baseline.id, key)}>
                  {t("Abrir caso anterior", "Open earlier case")}
                </a>
              </div>
              <div>
                <p>{t("Ahora", "Now")} · {outcomes(after)}</p>
                <a className="text-button" href={comparisonHref(progress.id, key)}>
                  {t("Abrir caso actual", "Open current case")}
                </a>
              </div>
            </div>
          </li>
        ))}
      </ul>}
    </>
  );
}
