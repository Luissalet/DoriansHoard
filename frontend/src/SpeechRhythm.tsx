import { useState } from "react";
import { API, useText } from "./shared";

type Sample = { start: number; end: number; text: string; min_probability?: number };
type Metrics = {
  words: number;
  words_per_minute: number;
  pause_count: number;
  median_pause_seconds: number | null;
};
type Profile = Metrics & {
  speaker: string;
  speech_seconds: number;
  cadence: Metrics & { version: "hoard.cadence/v1" };
  samples: Sample[];
};
type Analysis = { profiles: Profile[]; language: string; overlapping_marks: number };

function downloadCadence(cadence: Profile["cadence"]) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(cadence)], { type: "application/json" }));
  link.download = "cadence.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function SpeechRhythm({ api, act, busy, onSaved }: {
  api: API;
  act: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [analysis, setAnalysis] = useState<Analysis>();
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState(false);
  const profile = analysis?.profiles[index];
  const label = (p: Profile) => p.speaker || t("Sin etiqueta", "Unlabelled");
  const summary = profile && [
    profile.words + (profile.words === 1 ? t(" palabra en ", " word in ") : t(" palabras en ", " words in ")) + profile.speech_seconds + " s",
    profile.words_per_minute + t(" palabras/min", " words/min"),
    profile.pause_count + (profile.pause_count === 1 ? t(" pausa", " pause") : t(" pausas", " pauses")) + t(" de al menos 0,5 s", " of at least 0.5 s"),
    ...(profile.median_pause_seconds === null ? [] : [
      t("Mediana ", "Median ") + profile.median_pause_seconds + " s",
    ]),
  ].join(", ");

  async function load(file: File) {
    setAnalysis(undefined);
    setError(false);
    setIndex(0);
    setSelected([]);
    try {
      const transcript = JSON.parse(await file.text());
      setAnalysis(await api<Analysis>("/reflection/speech-rhythm", { transcript }));
    } catch (e) {
      if (e instanceof Error && ["network", "file_too_large"].includes(e.message)) throw e;
      setError(true);
    }
  }

  return (
    <details className="family-sources">
      <summary>{t("Analizar el ritmo de una transcripción", "Analyse transcript rhythm")}</summary>
      <p>{t(
        "Importa un JSON con segmentos o palabras y tiempos en segundos. Revisa las etiquetas de hablante y elige hasta ocho fragmentos. Solo se guardan los elegidos y el resumen del hablante.",
        "Import JSON with timed segments or words in seconds. Check speaker labels and pick up to eight excerpts. Only your picks and the speaker summary are saved.",
      )}</p>
      <div className="family-source-search">
        <label>{t("Transcripción JSON", "JSON transcript")}
          <input type="file" accept=".json,application/json" disabled={busy} onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void act(() => load(file));
          }} />
        </label>
        {analysis && profile && <label>{t("Hablante", "Speaker")}
          <select className="h-sel" disabled={busy} value={index} onChange={(event) => {
            setIndex(Number(event.target.value));
            setSelected([]);
          }}>
            {analysis.profiles.map((p, i) => <option key={i} value={i}>{label(p)}</option>)}
          </select>
        </label>}
      </div>
      {error && <p role="alert">{t(
        "Comprueba que el JSON incluya segments con text o words con word, y tiempos start y end válidos.",
        "Check the JSON for segments with text or words with word, and valid start and end times.",
      )}</p>}
      {analysis && !profile && <p role="status">{t(
        "No quedan fragmentos con texto sin solapamientos.",
        "No non-overlapping excerpts with text remain.",
      )}</p>}
      {analysis && profile && <>
        <strong>{summary}</strong>
        <p>{t(
          "Estimación sobre los intervalos marcados. Se omiten los solapamientos y los cambios de hablante no cuentan como pausas.",
          "Estimated from timed intervals. Overlaps are omitted and speaker changes do not count as pauses.",
        )} {t("Marcas omitidas por solapamiento", "Overlapping marks omitted")}: {analysis.overlapping_marks}</p>
        <div className="family-source-actions">
          <button type="button" className="h-btn" disabled={busy}
            onClick={() => downloadCadence(profile.cadence)}>
            {t("Descargar cadencia (JSON)", "Download cadence (JSON)")}
          </button>
          <small>{t(
            "Incluye el ritmo y las pausas de todas las muestras del hablante elegido, sin texto ni identificador.",
            "Includes pace and pauses across the selected speaker’s samples, without text or identifiers.",
          )}</small>
        </div>
        <ul className="family-source-results rhythm-samples">
          {profile.samples.map((sample, i) => (
            <li key={i}>
              <label>
                <input className="h-cas" type="checkbox" checked={selected.includes(i)}
                  disabled={busy || sample.text.length > 1000 || (selected.length >= 8 && !selected.includes(i))}
                  onChange={(e) => setSelected(e.target.checked ? [...selected, i] : selected.filter(n => n !== i))} />
                <span>{sample.text}
                  <small>{sample.start}–{sample.end} s
                    {sample.min_probability !== undefined && <>, {t("Probabilidad mínima", "Minimum probability")} {Math.round(sample.min_probability * 100)}%</>}
                    {sample.text.length > 1000 && t(", supera los 1000 caracteres por ejemplo", ", exceeds 1000 characters per example")}
                  </small>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="family-source-actions">
          <button type="button" className="h-btn h-btn-1" disabled={busy || !selected.length}
            onClick={(event) => {
              const details = event.currentTarget.closest("details");
              const picks = profile.samples.filter((_, i) => selected.includes(i));
              void act(async () => {
                await api("/reflection/cards", {
                  kind: "voice",
                  title: t("Ritmo del habla", "Speech rhythm") + ", " + label(profile).slice(0, 100),
                  author: (t("Transcripción", "Transcript") + ", " + label(profile)).slice(0, 100),
                  attribution: "attributed",
                  text: [summary, ...picks.map(s => `[${s.start}–${s.end} s] ${s.text}`)].join("\n"),
                  expression: {
                    feature: "rhythm",
                    language: analysis.language.slice(0, 80),
                    exact_examples: picks.map(s => s.text),
                  },
                });
                setSelected([]);
                if (details) details.open = false;
                await onSaved();
              });
            }}>
            {t("Guardar ritmo para revisar", "Save rhythm for review")} ({selected.length}/8)
          </button>
        </div>
      </>}
    </details>
  );
}
