import { Frame } from "./Shell";
import { CopyFamilyAddress, MissingFamilyItem, useFamilyArrival } from "./Family";
import { LinkedItem } from "./open-uri";
import { ReactNode, useContext, useEffect, useState } from "react";
import {
  Leaf,
  Palette,
  Coffee,
  LockKeyhole,
  Play,
  ArrowRight,
  RotateCcw,
  Download,
  Trash2,
} from "lucide-react";
import { API, Locale, useText } from "./shared";
import { Decisions } from "./Decisions";

type LabProps = {
  api: API;
  busy: boolean;
  act: (fn: () => Promise<void>) => Promise<void>;
  target: LinkedItem | null;
  clearTarget: () => void;
};
export function Lab(props: LabProps) {
  const t = useText();
  const [mode, setMode] = useState<"decisions" | "manual">("decisions");
  const activeMode = props.target ? (props.target.kind === "trial" ? "manual" : "decisions") : mode;
  useEffect(() => {
    if (props.target) setMode(props.target.kind === "trial" ? "manual" : "decisions");
  }, [props.target]);
  const changeMode = (next: typeof mode) => {
    props.clearTarget();
    setMode(next);
  };
  const modes = (
    <div className="h-seg" role="group" aria-label={t("Modo del laboratorio", "Laboratory mode")}>
      <button type="button" aria-pressed={activeMode === "decisions"} onClick={() => changeMode("decisions")} disabled={props.busy}>
        {t("Tus decisiones", "Your decisions")}
      </button>
      <button type="button" aria-pressed={activeMode === "manual"} onClick={() => changeMode("manual")} disabled={props.busy}>
        {t("Demostración manual", "Manual demonstration")}
      </button>
    </div>
  );
  return activeMode === "decisions" ? <Decisions {...props} modes={modes} /> : <ManualLab {...props} modes={modes} />;
}
type Option = {
  id: string;
  label: { es: string; en: string };
  minutes: number;
  traits: Record<string, number>;
};
type Scenario = {
  id: string;
  title: { es: string; en: string };
  description: { es: string; en: string };
  options: Option[];
};
type Trial = {
  id: string;
  scenario: Scenario;
  minutes: number;
  weights: Record<string, number>;
  digest: string;
  created_at: string;
  answered: boolean;
  payload?: {
    prediction: string;
    scores: Record<string, number>;
    weights: Record<string, number>;
  };
  choice?: string;
  match?: boolean;
  canonical_payload?: string;
};
function ManualLab({
  modes,
  api,
  busy,
  act,
  target,
  clearTarget,
}: LabProps & { modes: ReactNode }) {
  const t = useText(),
    lang = useContext(Locale),
    [scenarios, setScenarios] = useState<Scenario[]>([]),
    [scenarioId, setScenarioId] = useState("afternoon"),
    [minutes, setMinutes] = useState(60),
    [weights, setWeights] = useState<Record<string, number>>({
      calm: 3,
      autonomy: 3,
      curiosity: 3,
      connection: 2,
    }),
    [trial, setTrial] = useState<Trial | null>(null),
    [history, setHistory] = useState<Trial[]>([]),
    [historyOffset, setHistoryOffset] = useState(0),
    [historyFilter, setHistoryFilter] = useState('all'),
    [clearing, setClearing] = useState(false);
  const [missingTrial, setMissingTrial] = useState<string>();
  useEffect(() => {
    act(async () => {
      setScenarios(await api("/lab/scenarios"));
      setHistory(await api("/lab/trials"));
    });
  }, []);
  useEffect(() => {
    if (target?.kind !== "trial") return;
    let active = true;
    setMissingTrial(undefined);
    void act(async () => {
      try {
        const loaded = await api<Trial>("/lab/trials/" + encodeURIComponent(target.id));
        if (active) setTrial(loaded);
      } catch (error) {
        if (!active) return;
        if (error instanceof Error && error.message === "not_found") {
          setTrial(null);
          setMissingTrial(target.id);
        } else {
          throw error;
        }
      }
    });
    return () => { active = false; };
  }, [target]);
  const arrival = useFamilyArrival(
    trial && target?.id === trial.id ? target : null, "manual-trial", trial?.scenario.title[lang] ?? "",
  );
  const scenario =
    trial?.scenario ?? scenarios.find((s) => s.id === scenarioId);
  const options = scenario?.options ?? [];
  const labels: Record<string, string> = {
    calm: t("Calma", "Calm"),
    autonomy: t("Autonomía", "Autonomy"),
    curiosity: t("Curiosidad", "Curiosity"),
    connection: t("Compañía", "Connection"),
  };
  const prediction = trial?.payload?.prediction;
  const filteredHistory = history.filter(item => historyFilter === 'all' || item.answered === (historyFilter === 'answered'));
  const pageOffset = Math.min(historyOffset, Math.max(0, Math.floor((filteredHistory.length - 1) / 8) * 8));
  const selectAnswer = (choice: string) => {
    const trialId = trial!.id;
    return act(async () => {
      const answered = await api<Trial>("/lab/trials/" + trialId + "/answer", { choice });
      setTrial((selected) => selected?.id === trialId ? answered : selected);
      setHistory(await api("/lab/trials"));
    });
  };
  const name = (id?: string) =>
    options.find((o) => o.id === id)?.label[lang] ??
    (id === "abstain"
      ? t("Sin predicción única", "No unique prediction")
      : id === "skip"
        ? t("Pregunta saltada", "Question skipped")
        : t("Ninguna opción", "None of these"));
  return (
    <Frame title={t("Laboratorio", "Laboratory")} tools={modes}>
      {arrival}
      {target && missingTrial === target.id && <MissingFamilyItem back={() => {
        setTrial(null);
        clearTarget();
      }} />}
      <div className="h-aviso d-plain"><span className="h-crece">{t(
        "Agente de demostración: usa las prioridades que ajustes, no tu archivo.",
        "Demonstration agent: it uses the priorities you set, not your archive.",
      )}</span></div>
      <div className="d-two lab-grid">
        <div>
        <section className="arena-section" id="manual-trial" tabIndex={-1}>
          <div className="section-line">
            <h2>
              {scenario?.title[lang] ??
                t("Preparando escenario", "Preparing scene")}
            </h2>
            <span className="muted">{trial?.minutes ?? minutes} min</span>
          </div>
          <p>{scenario?.description[lang]}</p>
          <div
            className="arena"
            aria-label={t(
              "Escenario de tres actividades",
              "Three-activity scene",
            )}
          >
            <svg
              className="arena-paths"
              viewBox="0 0 600 340"
              preserveAspectRatio="none"
              role="img"
              aria-label={t(
                "Tres caminos conectan al agente con sus opciones.",
                "Three paths connect the agent to its options.",
              )}
            >
              <path
                d="M300 280 C 300 150 105 240 105 90 M300 280 L300 90 M300 280 C300 160 495 230 495 90"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray="5 7"
              />
              {prediction && prediction !== "abstain" && (
                <path
                  className="chosen-path"
                  d={
                    prediction === "garden"
                      ? "M300 280 C300 150 105 240 105 90"
                      : prediction === "studio"
                        ? "M300 280 L300 90"
                        : "M300 280 C300 160 495 230 495 90"
                  }
                  fill="none"
                  strokeWidth="4"
                />
              )}
            </svg>
            <div className="places">
              {options.map((o, i) => {
                const Icon = [Leaf, Palette, Coffee][i];
                return (
                  <div
                    key={o.id}
                    className={
                      "place " +
                      (prediction === o.id ? "chosen" : "") +
                      ((trial?.minutes ?? minutes) < o.minutes
                        ? " unavailable"
                        : "")
                    }
                  >
                    <div className="place-icon">
                      <Icon size={32} strokeWidth={1.4} />
                    </div>
                    <strong>{o.label[lang]}</strong>
                    <small>{o.minutes} min</small>
                    {trial?.choice === o.id && (
                      <span className="your-choice">
                        {t("Tu elección", "Your choice")}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div
              className={
                "agent " +
                (prediction && prediction !== "abstain"
                  ? "agent-" + prediction
                  : "")
              }
            >
              <span className="agent-core" />
              <span>{t("Agente demo", "Demo agent")}</span>
            </div>
          </div>
          {trial && <CopyFamilyAddress key={trial.id} kind="trial" id={trial.id} />}
          {!trial ? (
            <div className="arena-bottom">
              <button
                className="h-btn h-btn-1"
                disabled={busy || !scenario}
                onClick={() =>
                  act(async () => {
                    setTrial(
                      await api("/lab/trials", {
                        scenario: scenarioId,
                        minutes,
                        weights,
                      }),
                    );
                    setHistory(await api("/lab/trials"));
                  })
                }
              >
                <Play size={17} />
                {t("Preparar duelo ciego", "Start blind comparison")}
              </button>
            </div>
          ) : !trial.answered ? (
            <div className="blind-choice">
              <div className="sealed">
                <LockKeyhole size={18} />
                <strong>
                  {t(
                    "Predicción guardada y oculta",
                    "Prediction saved and hidden",
                  )}
                </strong>
              </div>
              <p>{t("¿Qué elegirías tú?", "What would you choose?")}</p>
              <div className="choice-buttons">
                {options.map((o) => (
                  <button
                    className="h-btn"
                    disabled={busy || o.minutes > trial.minutes}
                    key={o.id}
                    onClick={() => selectAnswer(o.id)}
                  >
                    {o.label[lang]}
                    {o.minutes > trial.minutes &&
                      ", " + t("Sin tiempo", "Not enough time")}
                  </button>
                ))}
                <button
                  className="h-btn h-btn-0"
                  disabled={busy}
                  onClick={() => selectAnswer("none")}
                >
                  {t("Ninguna", "None")}
                </button>
                <button
                  className="h-btn h-btn-0"
                  disabled={busy}
                  onClick={() => selectAnswer("skip")}
                >
                  {t("Saltar", "Skip")}
                </button>
              </div>
            </div>
          ) : (
            <div className="trial-result" role="status">
              <h3>
                {trial.payload?.prediction === "abstain"
                  ? t("El agente se ha abstenido.", "The agent abstained.")
                  : trial.choice === "skip"
                    ? t("Decisión saltada.", "Decision skipped.")
                    : trial.match
                      ? t(
                          "Habéis elegido lo mismo.",
                          "You chose the same activity.",
                        )
                      : t(
                          "Habéis elegido distinto.",
                          "You chose different activities.",
                        )}
              </h3>
              <p>
                {t("El agente eligió", "The agent chose")}:{" "}
                <strong>{name(prediction)}</strong>
              </p>
              <p>
                {t("Tú elegiste", "You chose")}:{" "}
                <strong>{name(trial.choice)}</strong>
              </p>
              <button className="h-btn h-btn-1" onClick={() => { clearTarget(); setTrial(null); }}>
                <RotateCcw size={16} />
                {t("Probar otro contexto", "Try another context")}
              </button>
            </div>
          )}
        </section>
      <section className="trial-history">
        <div className="section-line">
          <h2>
            {t("Tus pruebas", "Your trials")} <span>{history.length}</span>
          </h2>
          <button
            className="h-btn h-btn-0"
            disabled={!history.length}
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob(
                  [
                    JSON.stringify(
                      {
                        format: "selfhoard.lab.demo",
                        version: 1,
                        trials: history,
                      },
                      null,
                      2,
                    ),
                  ],
                  { type: "application/json" },
                ),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "Dorian-lab.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            <Download size={16} />
            {t("Exportar registro", "Export record")}
          </button>
        </div>
        {history.length > 0 && <div className="section-line">
          <label>{t('Mostrar pruebas', 'Show trials')}
            <select className="h-sel" aria-label={t('Mostrar pruebas', 'Show trials')} value={historyFilter} disabled={busy}
              onChange={event => {setHistoryFilter(event.target.value); setHistoryOffset(0);}}>
              <option value="all">{t('Todas', 'All')}</option>
              <option value="pending">{t('Pendientes', 'Pending')}</option>
              <option value="answered">{t('Respondidas', 'Answered')}</option>
            </select>
          </label>
          <p role="status" className="small-note">{filteredHistory.length ? `${pageOffset + 1}–${Math.min(pageOffset + 8, filteredHistory.length)} / ${filteredHistory.length}` : t('No hay pruebas con este filtro.', 'No trials match this filter.')}</p>
        </div>}
        {filteredHistory.slice(pageOffset, pageOffset + 8).map((h) => (
          <button className="d-row d-trial trial-row" key={h.id} onClick={() => { clearTarget(); setTrial(h); }}>
            <span>
              {h.scenario.title[lang]}
              <small>
                {new Date(h.created_at).toLocaleString(lang)}, {h.minutes} min
              </small>
            </span>
            <span>
              {h.answered
                ? t("Ver resultado", "View result")
                : t("Continuar", "Continue")}
              <ArrowRight size={15} />
            </span>
          </button>
        ))}
        {filteredHistory.length > 8 && <nav className="section-line" aria-label={t('Páginas de pruebas', 'Trial pages')}>
          <button className="h-btn" disabled={busy || pageOffset === 0} onClick={() => setHistoryOffset(Math.max(0, pageOffset - 8))}>{t('Anteriores', 'Previous')}</button>
          <button className="h-btn" disabled={busy || pageOffset + 8 >= filteredHistory.length} onClick={() => setHistoryOffset(pageOffset + 8)}>{t('Siguientes', 'Next')}</button>
        </nav>}
        {history.length > 0 && (
          <div className="history-delete">
            {clearing ? (
              <>
                <span>
                  {t(
                    "¿Eliminar todos los registros de este laboratorio?",
                    "Delete all records in this laboratory?",
                  )}
                </span>
                <button
                  className="h-btn h-btn-x h-lleno"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      await api("/lab/trials", undefined, "DELETE");
                      setHistory([]);
                      setTrial(null);
                      setClearing(false);
                    })
                  }
                >
                  {t("Eliminar", "Delete")}
                </button>
                <button
                  className="h-btn h-btn-0"
                  onClick={() => setClearing(false)}
                >
                  {t("Cancelar", "Cancel")}
                </button>
              </>
            ) : (
              <button
                className="h-btn h-btn-0 h-btn-x"
                onClick={() => setClearing(true)}
              >
                <Trash2 size={15} />
                {t("Eliminar registros", "Delete records")}
              </button>
            )}
          </div>
        )}
      </section>
        </div>
        <aside className="lab-controls">
          <h2>{t("El criterio del agente", "The agent’s criteria")}</h2>
          <fieldset disabled={!!trial || busy}>
            <label>
              {t("Escenario", "Scenario")}
              <select className="h-sel"
                value={trial?.scenario.id ?? scenarioId}
                onChange={(e) => setScenarioId(e.target.value)}
              >
                {scenarios.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.title[lang]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Tiempo disponible", "Available time")}
              <select className="h-sel"
                value={trial?.minutes ?? minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
              >
                {[10, 20, 30, 45, 60, 90].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
            {Object.entries(trial?.weights ?? weights).map(([key, value]) => (
              <label className="range-label" key={key}>
                <span>
                  {labels[key]}
                  <strong>{value}</strong>
                </span>
                <input className="h-des"
                  type="range"
                  min="0"
                  max="5"
                  value={value}
                  onChange={(e) =>
                    setWeights({ ...weights, [key]: Number(e.target.value) })
                  }
                />
              </label>
            ))}
          </fieldset>
          {trial && (
            <details className="seal-detail">
              <summary>
                {t("Registro de la predicción", "Prediction record")}
              </summary>
              <p>{trial.created_at}</p>
              <code>{trial.digest}</code>
              <p>
                {t(
                  "Sello SHA-256, comprobable en la exportación.",
                  "SHA-256 seal, verifiable in the export.",
                )}
              </p>
            </details>
          )}
          {trial?.answered && (
            <div className="score-detail">
              <h3>{t("Cómo decidió", "How it decided")}</h3>
              <p className="small-note">
                {t(
                  "Prioridad por atributo de cada actividad que cabe. Con empate, se abstiene.",
                  "Priority times attribute of each activity that fits. It abstains on a tie.",
                )}
              </p>
              {Object.entries(trial.payload!.scores).map(([id, value]) => (
                <div className="score-line" key={id}>
                  <span>{name(id)}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </Frame>
  );
}
