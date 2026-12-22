import { type ReactNode, useEffect, useRef, useState } from "react";
import { CopyFamilyAddress } from "./Family";
import { comparisonHref } from "./open-uri";
import { API, useText } from "./shared";

type Outcome = { left: boolean | null; right: boolean | null };
const changeTypes = ["improved", "regressed", "reported", "unreported"] as const;
type Change = typeof changeTypes[number];
type PreviousEvaluation = {
  id: string; request_id: string; common_cases: number; archive_uri?: string; evaluation_name?: string;
};
type Progress = {
  id: string; total_cases: number; changed_cases: number;
  matches: PreviousEvaluation[]; baseline: PreviousEvaluation | null;
  cases: { key: string; before: Outcome; after: Outcome; changes?: Partial<Record<keyof Outcome, Change>> }[];
  change_counts?: Record<Change, number>;
};

export const evaluationProgressId = (id: string) => "evaluation-progress-" + id;

export function EvaluationProgress({
  api, path, renderArchive, deliveryId, previousRequestId, prepareCases, sending,
}: {
  api: API; path: string; renderArchive: (baseline: PreviousEvaluation) => ReactNode;
  deliveryId?: string; previousRequestId?: string;
  prepareCases?: (keys: ReadonlySet<string>) => void; sending: boolean;
}) {
  const t = useText();
  const [progress, setProgress] = useState<Progress>();
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [changesOnly, setChangesOnly] = useState(false);
  const [changeType, setChangeType] = useState<Change | "">("");
  const panel = useRef<HTMLDetailsElement>(null);
  const lastLoad = useRef(0);

  useEffect(() => {
    if (!previousRequestId) return;
    if (panel.current) panel.current.open = true;
    void load(previousRequestId);
  }, [previousRequestId]);

  async function load(requestId = "") {
    const attempt = ++lastLoad.current;
    setSelected(requestId);
    setLoading(true);
    setError(false);
    try {
      const result = await api<Progress>(path +
        (requestId ? "?previous_request_id=" + encodeURIComponent(requestId) : ""));
      if (attempt === lastLoad.current) {
        setProgress(result);
        setSelected(result.baseline?.request_id ?? "");
      }
    } catch {
      if (attempt === lastLoad.current) setError(true);
    } finally {
      if (attempt === lastLoad.current) setLoading(false);
    }
  }

  return (
    <details ref={panel} id={deliveryId ? evaluationProgressId(deliveryId) : undefined} tabIndex={-1}
      onToggle={(event) => {
      if (event.currentTarget.open && !previousRequestId && !loading) void load(selected);
    }}>
      <summary>{t("Comparar con una evaluación anterior", "Compare with an earlier evaluation")}</summary>
      {progress && progress.matches.length > 1 && (
        <label>
          {t("Evaluación anterior", "Earlier evaluation")}
          <select className="h-sel" disabled={loading} value={selected} onChange={(event) => void load(event.target.value)}>
            {progress.matches.map((item, index) => (
              <option key={item.request_id} value={item.request_id}>
                {item.evaluation_name || t("Evaluación", "Evaluation") + " " + (index + 1)}
                {", "}{item.common_cases} {item.common_cases === 1 ? t("caso en común", "matching case") : t("casos en común", "matching cases")}
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && <p role="status">{t("Buscando evaluaciones anteriores…", "Looking for earlier evaluations…")}</p>}
      {error && <div className="family-source-actions">
        <span role="alert">{t("No se pudo comparar la evaluación.", "Could not compare the evaluation.")}</span>
        <button type="button" className="h-btn" onClick={() => void load(selected)} disabled={loading}>
          {t("Reintentar", "Retry")}
        </button>
      </div>}
      {!loading && !error && progress && (progress.baseline ? (
        <>
          {renderArchive(progress.baseline)}
          <CopyFamilyAddress kind="comparison" id={progress.id} locator={"against:" + progress.baseline.request_id}
            label={t("Copiar dirección del contraste", "Copy comparison address")} />
          <EvaluationChanges progress={progress} baseline={progress.baseline}
            changesOnly={changesOnly} toggleChanges={() => setChangesOnly((current) => !current)}
            changeType={changeType} selectChange={setChangeType} prepareCases={prepareCases} sending={sending} />
        </>
      ) : <p>{t("No hay una evaluación anterior con los mismos procedimientos, criterios y algún caso en común.",
        "There is no earlier evaluation with the same procedures, criteria and a matching case.")}</p>)}
    </details>
  );
}

function EvaluationChanges({
  progress, baseline, changesOnly, toggleChanges, changeType, selectChange, prepareCases, sending,
}: {
  progress: Progress; baseline: PreviousEvaluation; changesOnly: boolean; toggleChanges: () => void;
  changeType: Change | ""; selectChange: (value: Change | "") => void;
  prepareCases?: (keys: ReadonlySet<string>) => void; sending: boolean;
}) {
  const t = useText();
  const label = (passed: boolean | null) => passed === true ? t("cumple", "passes")
    : passed === false ? t("no cumple", "fails") : t("sin resultado", "no result");
  const outcomes = ({ left, right }: Outcome) => <>A {label(left)} · B {label(right)}</>;
  const changes = {
    improved: t("Empieza a cumplir", "Starts passing"),
    regressed: t("Deja de cumplir", "Stops passing"),
    reported: t("Aparece un resultado", "Outcome reported"),
    unreported: t("Se pierde el resultado", "Outcome missing"),
  };
  const cases = changesOnly ? progress.cases.filter(({ before, after, changes: bySide }) =>
    changeType ? Object.values(bySide ?? {}).includes(changeType)
      : before.left !== after.left || before.right !== after.right
  ) : progress.cases;
  return (
    <>
      <p role="status">{t("Casos comparables", "Comparable cases")} {progress.cases.length} {t("de", "of")} {progress.total_cases}
        {", "}{t("Casos con cambios", "Cases that changed")} {progress.changed_cases}</p>
      <div className="family-source-actions">
        <a className="h-btn h-btn-0" href={comparisonHref(baseline.id)}>
          {t("Abrir evaluación anterior", "Open earlier evaluation")}
          {baseline.evaluation_name && ", " + baseline.evaluation_name}
        </a>
        <button type="button" className="h-btn h-btn-0" aria-pressed={changesOnly} onClick={toggleChanges}>
          {t("Solo cambios", "Changes only")}
        </button>
        {changesOnly && <label>
          {t("Tipo de cambio", "Change type")}
          <select className="h-sel" value={changeType} onChange={(event) => selectChange(event.target.value as Change | "")}>
            <option value="">{t("Todos los cambios", "All changes")}</option>
            {changeTypes.map((change) => (
              <option key={change} value={change}>{changes[change]}, {progress.change_counts?.[change] ?? 0}</option>
            ))}
          </select>
        </label>}
        {prepareCases && cases.length > 0 && (
          <button type="button" className="h-btn" disabled={sending}
            onClick={() => prepareCases(new Set(cases.map(({ key }) => key)))}>
            {t("Preparar casos visibles", "Prepare visible cases")}
          </button>
        )}
      </div>
      {!cases.length && <p role="status">{changeType && progress.changed_cases > 0
        ? t("No hay casos con este tipo de cambio.", "No cases have this type of change.")
        : t("No hay cambios entre las dos evaluaciones en los casos comparados.",
          "No outcomes changed between the two evaluations.")}</p>}
      {cases.length > 0 && <ul className="family-source-results">
        {cases.map(({ key, before, after, changes: bySide }) => (
          <li key={key}>
            <strong>{key}</strong>
            <div className="family-source-actions">
              {bySide?.left && <span>A · {changes[bySide.left]}</span>}
              {bySide?.right && <span>B · {changes[bySide.right]}</span>}
            </div>
            <div className="form-two">
              <div>
                <p>{t("Antes", "Before")}: {outcomes(before)}</p>
                <a className="h-btn h-btn-0" href={comparisonHref(baseline.id, key)}>
                  {t("Abrir caso anterior", "Open earlier case")}
                </a>
              </div>
              <div>
                <p>{t("Ahora", "Now")}: {outcomes(after)}</p>
                <a className="h-btn h-btn-0" href={comparisonHref(progress.id, key)}>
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
