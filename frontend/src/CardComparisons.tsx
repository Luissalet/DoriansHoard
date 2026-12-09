import { useEffect, useRef, useState } from "react";
import { API, useText } from "./shared";
import { openFamilyItem } from "./Family";

type Ref = { uri: string; revision: string; locator?: string };
type Reply = { id: string; ref: Ref; question: string; text: string; direct: boolean };
type CaseResult = { key: string; left_pass: boolean; right_pass: boolean; left_output: Ref; right_output: Ref };
type Receipt = {
  request_id: string;
  status: "done" | "pending" | "failed";
  result?: Ref;
  retryable?: boolean;
  details?: { comparison?: { file: Ref }; chosen?: "left" | "right" | "tie"; reason?: string; cases?: CaseResult[] };
};
type Variants = { left: Ref; right: Ref };
type Delivery = { operation: string; receipt: Receipt; variants?: Variants; attached?: boolean };
type SentInput = { ref: Ref; text: string; question?: string; title?: string };
type Material = { card: Ref; examples: { source: Ref; excerpt: string }[]; replies: Reply[]; deliveries: Delivery[] };
type ProjectChoices = { projects: { name: string; ref: Ref; remembered: boolean }[]; unavailable?: boolean };

const deliveryLabels: Record<string, { heading: [string, string]; open: [string, string] }> = {
  attach_style_comparison: {
    heading: ["Juicio recibido", "Received judgment"],
    open: ["Abrir juicio adjunto", "Open attached judgment"],
  },
  compare_style_pair: {
    heading: ["Comparación de estilo", "Style comparison"],
    open: ["Abrir juicio de estilo", "Open style judgment"],
  },
  evaluate_procedure_pair: {
    heading: ["Evaluación de procedimientos", "Procedure evaluation"],
    open: ["Abrir evaluación", "Open evaluation"],
  },
};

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
  const [sendError, setSendError] = useState("");
  const [focusReceipt, setFocusReceipt] = useState<string>();
  const historyRef = useRef<HTMLUListElement>(null);
  const left = material?.replies.find((reply) => reply.id === leftId);
  const right = material?.replies.find((reply) => reply.id === rightId);
  const projectReady = Boolean(project.uri.trim() && project.revision.trim());

  useEffect(() => {
    if (!focusReceipt || !historyRef.current) return;
    const row = Array.from(historyRef.current.children).find((item) =>
      item.getAttribute("data-request-id") === focusReceipt,
    );
    if (row instanceof HTMLElement) {
      row.focus();
      setFocusReceipt(undefined);
    }
  }, [material, focusReceipt]);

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

  async function deliver(endpoint: string, data: unknown, attaching = false) {
    setSending(true);
    setSendError("");
    try {
      const receipt = await api<Receipt>(endpoint, data);
      await load();
      setFocusReceipt(receipt.request_id);
    } catch (error) {
      if (attaching) {
        const code = error instanceof Error ? error.message : "";
        setSendError(code === "comparison_revision_unavailable"
          ? t("La revisión del archivo del juicio ya no está disponible.", "This revision of the judgment file is no longer available.")
          : t("No se pudo adjuntar el juicio guardado.", "Could not attach the saved judgment."));
      } else {
        setSendError(t("No se pudo preparar el envío.", "Could not prepare the delivery."));
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <details className="family-sources card-comparisons" onToggle={(event) => {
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
          {sending && <p role="status">{t("Actualizando comparación…", "Updating comparison…")}</p>}
          {sendError && <p role="alert">{sendError}</p>}
          {material.deliveries.length > 0 && (
            <section>
              <h4>{t("Comparaciones guardadas", "Saved comparisons")}</h4>
              <ul ref={historyRef} className="family-source-results comparison-history">
                {material.deliveries.map(({ operation, receipt, variants, attached }) => (
                  <li key={operation + receipt.request_id} tabIndex={-1} data-request-id={receipt.request_id}>
                    <ComparisonResult api={api} operation={operation} receipt={receipt} sending={sending}
                      retry={() => deliver(path + "/comparisons/" + encodeURIComponent(receipt.request_id) + "/resume", {})} />
                    {operation === "compare_style_pair" && receipt.status === "done" && receipt.result?.uri.startsWith("hoard://atlas/file/") && (
                      attached ? <p>{t("Juicio adjunto a esta ficha.", "Judgment attached to this card.")}</p> : (
                        <button type="button" className="secondary small" disabled={sending} onClick={() =>
                          deliver(path + "/comparisons/" + encodeURIComponent(receipt.request_id) + "/attach", {}, true)
                        }>{t("Adjuntar juicio a la ficha", "Attach judgment to card")}</button>
                      )
                    )}
                    {variants && <ComparisonInputs api={api} requestId={receipt.request_id} variants={variants} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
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
          <ProjectPicker api={api} path={path} value={project} change={setProject} />
          {left && right && (
            <form className="family-source-search" onSubmit={(event) => {
              event.preventDefault();
              void deliver(path + "/style-comparison", {
                project, left_id: left.id, right_id: right.id, prompt: prompt.trim() || left.question,
              });
            }}>
              <label>
                {t("Pregunta de comparación", "Comparison prompt")}
                <input value={prompt} placeholder={left.question} onChange={(event) => setPrompt(event.target.value)} />
              </label>
              <button type="submit" className="secondary small" disabled={sending || !projectReady}>
                {t("Comparar estilo en Hyde", "Compare style in Hyde")}
              </button>
            </form>
          )}
          <ProcedureForm
            source={material.examples[0].source}
            sending={sending || !projectReady}
            send={(payload) => deliver(path + "/procedure-comparison", { project, ...payload })}
          />
        </>
      )}
    </details>
  );
}

function ProjectPicker({ api, path, value, change }: {
  api: API; path: string; value: Ref; change: (value: Ref) => void;
}) {
  const t = useText();
  const [choices, setChoices] = useState<ProjectChoices>();
  const [loading, setLoading] = useState(false);
  const selected = choices?.projects.find(({ ref }) => ref.uri === value.uri);

  async function load() {
    setLoading(true);
    try {
      setChoices(await api<ProjectChoices>(path + "/comparison-projects"));
    } catch {
      setChoices({ projects: [], unavailable: true });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="family-source-search">
        {!choices && (
          <button type="button" className="secondary small" disabled={loading} onClick={load}>
            {loading ? t("Buscando proyectos…", "Loading projects…") : t("Buscar proyectos en Atlas", "Find projects in Atlas")}
          </button>
        )}
        {choices && choices.projects.length > 0 && (
          <label>
            {t("Proyecto de Atlas", "Atlas project")}
            <select aria-label={t("Proyecto de Atlas", "Atlas project")} value={selected?.ref.uri ?? ""} onChange={(event) => {
              const found = choices.projects.find(({ ref }) => ref.uri === event.target.value);
              change(found?.ref ?? emptyRef);
            }}>
              <option value="">{t("Elige un proyecto", "Choose a project")}</option>
              {choices.projects.map(({ name, ref }) => <option key={ref.uri} value={ref.uri}>{name}</option>)}
            </select>
          </label>
        )}
        {choices && choices.projects.length === 0 && (
          <>
            <p role="status">{choices.unavailable ? t("Atlas no está disponible.", "Atlas is unavailable.")
              : t("Atlas no ha devuelto proyectos.", "Atlas returned no projects.")}</p>
            <button type="button" className="text-button" disabled={loading} onClick={load}>{t("Reintentar", "Retry")}</button>
          </>
        )}
      </div>
      {selected && !value.revision && (
        <p role="status">{t("Atlas no indica la revisión de este proyecto.", "Atlas does not provide a revision for this project.")}</p>
      )}
      {selected?.remembered && value.revision === selected.ref.revision && (
        <p className="muted">{t("Revisión usada en un envío anterior.", "Revision used in an earlier delivery.")}</p>
      )}
      {selected?.ref.revision ? (
        <details>
          <summary>{t("Ver dirección y revisión del proyecto", "View project address and revision")}</summary>
          <RefFields label={t("Proyecto Atlas", "Atlas project")} value={value} change={change} />
        </details>
      ) : (
        <RefFields label={t("Proyecto Atlas", "Atlas project")} value={value} change={change} />
      )}
    </div>
  );
}

function ComparisonInputs({ api, requestId, variants }: { api: API; requestId: string; variants: Variants }) {
  const t = useText();
  const entries = [
    { label: t("Variante A", "Variant A"), ref: variants.left },
    { label: t("Variante B", "Variant B"), ref: variants.right },
  ].filter(({ ref }) => ref.uri.startsWith("hoard://dorian/"));
  const [results, setResults] = useState<PromiseSettledResult<SentInput>[]>([]);
  const [loading, setLoading] = useState(false);
  if (!entries.length) return null;

  async function load() {
    setLoading(true);
    setResults(await Promise.allSettled(entries.map(({ ref }) =>
      api<SentInput>("/reflection/comparison-input", { request_id: requestId, ref }),
    )));
    setLoading(false);
  }

  return (
    <details onToggle={(event) => {
      if (event.currentTarget.open && !loading) void load();
    }}>
      <summary>{t("Ver variantes enviadas", "View sent variants")}</summary>
      {loading ? <p role="status">{t("Cargando las variantes…", "Loading variants…")}</p> : (
        <div className="form-two">
          {results.map((result, index) => (
            <section key={entries[index].label}>
              <h4>{entries[index].label}</h4>
              {result.status === "fulfilled" ? (
                <>
                  <p>{result.value.question ?? result.value.title}</p>
                  <blockquote>{result.value.text}</blockquote>
                  <a className="text-button" href={"#" + result.value.ref.uri.slice("hoard://dorian".length)}>
                    {t("Abrir en Dorian", "Open in Dorian")}
                  </a>
                </>
              ) : <p role="status">{t("Esta revisión ya no está disponible.", "This revision is no longer available.")}</p>}
            </section>
          ))}
        </div>
      )}
    </details>
  );
}

function RefFields({ label, value, change, locator = false }: {
  label: string; value: Ref; change: (value: Ref) => void; locator?: boolean;
}) {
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
      {locator && (
        <label>{t("Localizador (opcional)", "Locator (optional)")}
          <input value={value.locator ?? ""} onChange={(event) => change({
            ...value, locator: event.target.value || undefined,
          })} />
        </label>
      )}
    </fieldset>
  );
}

type ProcedureCase = { key: string; input: Ref; expected: Ref };
type CheckValue = string | number | boolean | null;
type ProcedureFormData = {
  variants: { left: Ref; right: Ref };
  cases: ProcedureCase[];
  success: { key: string; field: string; op: string; expected: CheckValue }[];
};
const emptyRef: Ref = { uri: "", revision: "" };

function criterionValue(text: string): CheckValue {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object") return parsed as CheckValue;
  } catch {
    return text;
  }
  return text;
}

function ProcedureForm({ source, sending, send }: {
  source: Ref; sending: boolean; send: (payload: ProcedureFormData) => Promise<void>;
}) {
  const t = useText();
  const [left, setLeft] = useState(emptyRef);
  const [right, setRight] = useState(emptyRef);
  const [cases, setCases] = useState<ProcedureCase[]>([{ key: "case-1", input: source, expected: emptyRef }]);
  const [nextCase, setNextCase] = useState(2);
  const [field, setField] = useState("");
  const [operator, setOperator] = useState("eq");
  const [value, setValue] = useState("");

  function updateCase(index: number, patch: Partial<ProcedureCase>) {
    setCases((items) => items.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  return (
    <details className="family-sources">
      <summary>{t("Evaluar procedimientos en Pygmalion", "Evaluate procedures in Pygmalion")}</summary>
      <form className="comparison-procedure-form" onSubmit={(event) => {
        event.preventDefault();
        void send({
          variants: { left, right }, cases,
          success: [{ key: "result", field, op: operator, expected: criterionValue(value) }],
        });
      }}>
        <RefFields label={t("Procedimiento A", "Procedure A")} value={left} change={setLeft} locator />
        <RefFields label={t("Procedimiento B", "Procedure B")} value={right} change={setRight} locator />
        {cases.map((item, index) => (
          <fieldset className="comparison-case" key={item.key}>
            <legend>{t("Caso", "Case")} {index + 1}</legend>
            <RefFields label={t("Entrada", "Input")} value={item.input}
              change={(input) => updateCase(index, { input })} locator />
            <RefFields label={t("Resultado esperado", "Expected output")} value={item.expected}
              change={(expected) => updateCase(index, { expected })} locator />
            {cases.length > 1 && <button type="button" className="text-button" onClick={() =>
              setCases((items) => items.filter((entry) => entry.key !== item.key))
            }>{t("Quitar caso", "Remove case")}</button>}
          </fieldset>
        ))}
        <button type="button" className="text-button" onClick={() => {
          setCases((items) => [...items, { key: "case-" + nextCase, input: emptyRef, expected: emptyRef }]);
          setNextCase(nextCase + 1);
        }}>{t("Añadir caso", "Add case")}</button>
        <fieldset className="form-two">
          <legend>{t("Criterio de éxito", "Success criterion")}</legend>
          <label>{t("Campo JSON", "JSON field")}
            <input required value={field} placeholder="/status" onChange={(event) => setField(event.target.value)} />
          </label>
          <label>{t("Operación", "Operator")}
            <select value={operator} onChange={(event) => setOperator(event.target.value)}>
              <option value="eq">{t("Igual a", "Equals")}</option>
              <option value="contains">{t("Contiene", "Contains")}</option>
              <option value="gte">{t("Mayor o igual que", "Greater than or equal to")}</option>
            </select>
          </label>
          <label>{t("Valor esperado", "Expected value")}
            <input value={value} onChange={(event) => setValue(event.target.value)} />
          </label>
        </fieldset>
        <button type="submit" className="secondary small" disabled={sending}>
          {t("Enviar evaluación", "Send evaluation")}
        </button>
      </form>
    </details>
  );
}

function ComparisonResult({ api, operation, receipt, sending, retry }: {
  api: API; operation: string; receipt: Receipt; sending: boolean; retry: () => void;
}) {
  const t = useText();
  const labels = deliveryLabels[operation];
  const heading = labels ? t(...labels.heading) : t("Comparación", "Comparison");
  const openLabel = labels ? t(...labels.open) : t("Abrir resultado", "Open result");
  if (receipt.status !== "done") {
    const pending = receipt.status === "pending";
    return (
      <>
        <h5>{heading}</h5>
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
      <h5>{heading}</h5>
      {chosen && <p>{choices[chosen]} · {receipt.details?.reason}</p>}
      <OpenComparisonRef api={api} destination={destination} label={openLabel} />
      <p className="muted">{t("Revisión", "Revision")} · {destination.revision}
        {destination.locator && ` · ${destination.locator}`}
      </p>
      {!!receipt.details?.cases?.length && (
        <ul className="family-source-results">
          {receipt.details.cases.map((item) => (
            <li key={item.key}>
              <p>{item.key} · A {item.left_pass ? t("cumple", "passes") : t("no cumple", "fails")}
                {" · "}B {item.right_pass ? t("cumple", "passes") : t("no cumple", "fails")}
              </p>
              <div className="family-source-actions">
                <OpenComparisonRef api={api} destination={item.left_output} label={t("Abrir salida A", "Open output A")} />
                <OpenComparisonRef api={api} destination={item.right_output} label={t("Abrir salida B", "Open output B")} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function OpenComparisonRef({ api, destination, label }: { api: API; destination: Ref; label: string }) {
  const t = useText();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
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
      }}>{opening ? t("Abriendo…", "Opening…") : label}</button>
      {error && <p role="alert">{t("No se pudo abrir el elemento.", "Could not open the item.")}</p>}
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
