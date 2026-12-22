import { type RefObject, useEffect, useRef, useState } from "react";
import { API, searchText, useText } from "./shared";
import { CopyFamilyAddress, openFamilyItem, useFamilyArrival } from "./Family";
import { ComparisonFiles } from "./ComparisonFiles";
import { EvaluationProgress, evaluationProgressId } from "./EvaluationProgress";
import { EvaluationFilePreview } from "./EvaluationFilePreview";
import { deliveryLabels } from "./comparison-labels";
import { comparisonHref, LinkedItem } from "./open-uri";

export type Ref = { uri: string; revision: string; locator?: string };
type Reply = { id: string; ref: Ref; question: string; text: string; direct: boolean };
type CaseResult = {
  key: string; input?: Ref; expected?: Ref; left_pass: boolean | null; right_pass: boolean | null;
  left_output?: Ref | null; right_output?: Ref | null;
};
type Evaluation = { cases: CaseResult[]; left_passes: number; right_passes: number; unreported: number };
const hasEvaluationIssue = (item: CaseResult) => item.left_pass !== true || item.right_pass !== true;
const caseElementId = (deliveryId: string, caseKey: string) => "comparison-case-" + deliveryId + "-" + encodeURIComponent(caseKey);
type Judgment = { chosen: "left" | "right" | "tie"; reason: string };
type StyleMatch = { id: string; request_id: string; prompt: string; reversed: boolean };
type StyleContrastResult = {
  owner: Judgment & { prompt: string };
  matches: StyleMatch[];
  external?: StyleMatch & Partial<Judgment> & { error?: string };
  agreement?: boolean;
};
type StyleExample = { source: Ref; excerpt: string };
export type Receipt = {
  request_id: string;
  status: "done" | "pending" | "failed";
  result?: Ref;
  retryable?: boolean;
  case_counts?: { cases: number; issues: number };
  details?: Partial<Judgment> & { comparison?: { file: Ref }; cases?: CaseResult[]; examples?: StyleExample[]; prompt?: string };
};
type Variants = { left: Ref; right: Ref };
type Configuration = { project: Ref; prompt?: string; cases?: ProcedureCase[]; success?: ProcedureCheck[] };
type Delivery = {
  id?: string; operation: string; receipt: Receipt; variants?: Variants; attached?: boolean;
  configuration?: Configuration; evaluation?: Evaluation; archive_uri?: string; evaluation_name?: string;
  related_receipts?: { id: string; ref: Ref }[];
};
type SentInput = { ref: Ref; text: string; question?: string; title?: string };
type ComparisonPairInputs = {
  variants: Variants; inputs: Partial<Record<keyof Variants, SentInput | null>>;
};
type Material = { card: Ref; examples: StyleExample[]; replies: Reply[]; deliveries: Delivery[] };
type ProjectChoices = { projects: { name: string; ref: Ref; remembered: boolean }[]; unavailable?: boolean };

export function comparisonResumePath(cardId: string, requestId: string) {
  return "/reflection/cards/" + encodeURIComponent(cardId) + "/comparisons/" + encodeURIComponent(requestId) + "/resume";
}

export function CardComparisons({ api, cardId, initialReplyId, target, historyOnly, backToComparisons }: {
  api: API; cardId: string; initialReplyId?: string; target: LinkedItem | null; historyOnly: boolean; backToComparisons?: () => void;
}) {
  const t = useText();
  const path = "/reflection/cards/" + encodeURIComponent(cardId);
  const [material, setMaterial] = useState<Material>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [leftId, setLeftId] = useState(initialReplyId ?? "");
  const [rightId, setRightId] = useState("");
  const [replyQuery, setReplyQuery] = useState("");
  const [project, setProject] = useState<Ref>({ uri: "", revision: "" });
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [focusReceipt, setFocusReceipt] = useState<string>();
  const [restoredProcedure, setRestoredProcedure] = useState<{ version: number; draft: ProcedureFormData }>();
  const [focusStyle, setFocusStyle] = useState(false);
  const [missingReply, setMissingReply] = useState(false);
  const [focusPair, setFocusPair] = useState(Boolean(initialReplyId));
  const panel = useRef<HTMLDetailsElement>(null);
  const historyRef = useRef<HTMLUListElement>(null);
  const styleHeading = useRef<HTMLHeadingElement>(null);
  const promptRef = useRef<HTMLInputElement>(null);
  const rightPicker = useRef<HTMLSelectElement>(null);
  const replies = material?.replies ?? [];
  const left = replies.find((reply) => reply.id === leftId);
  const right = replies.find((reply) => reply.id === rightId);
  const needle = searchText(replyQuery.trim());
  const matches = needle ? replies.filter((reply) => searchText(reply.question + " " + reply.text).includes(needle)) : replies;
  const matchingIds = new Set(matches.map((reply) => reply.id));
  const visibleReplies = needle ? replies.filter((reply) => matchingIds.has(reply.id) || reply.id === leftId || reply.id === rightId) : replies;
  const projectReady = Boolean(project.uri.trim() && project.revision.trim());
  const targetDelivery = target ? material?.deliveries.find((item) => item.id === target.id) : undefined;
  const targetCase = targetDelivery?.evaluation?.cases.find((item) => item.key === target?.caseKey);
  const addressedProgress = targetDelivery?.evaluation && target?.previousRequestId;
  const arrivalId = targetDelivery && target
    ? addressedProgress ? evaluationProgressId(target.id)
      : targetCase ? caseElementId(target.id, targetCase.key) : "comparison-receipt-" + target.id
    : null;
  const arrival = useFamilyArrival(
    targetDelivery ? target : null,
    arrivalId,
    addressedProgress ? t("Contraste de evaluaciones", "Evaluation comparison")
      : targetCase ? t("Caso", "Case") + " " + targetCase.key
      : t(...(deliveryLabels[targetDelivery?.operation ?? ""]?.heading ?? ["Recibo de comparación", "Comparison receipt"])),
  );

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

  useEffect(() => {
    if (!focusStyle) return;
    (promptRef.current ?? styleHeading.current)?.focus();
    setFocusStyle(false);
  }, [focusStyle]);

  useEffect(() => {
    if ((initialReplyId || target) && panel.current) panel.current.open = true;
  }, [initialReplyId, target]);

  useEffect(() => {
    if (!focusPair || !material) return;
    (rightPicker.current ?? styleHeading.current)?.focus();
    setFocusPair(false);
  }, [focusPair, material]);

  function restoreStylePair(variants: Variants, question: string) {
    const findReply = (ref: Ref) => material?.replies.find((reply) =>
      reply.ref.uri === ref.uri && reply.ref.revision === ref.revision && reply.ref.locator === ref.locator,
    )?.id ?? "";
    const left = findReply(variants.left);
    const right = findReply(variants.right);
    setLeftId(left);
    setRightId(right);
    setPrompt(question);
    setMissingReply(!left || !right);
    setFocusStyle(true);
  }

  function restore(variants: Variants, configuration: Configuration, caseKeys?: ReadonlySet<string>) {
    setProject(configuration.project);
    if (configuration.cases && configuration.success) {
      const draft: ProcedureFormData = { variants, cases: configuration.cases, success: configuration.success };
      if (caseKeys) {
        draft.cases = configuration.cases.filter((item) => caseKeys.has(item.key));
        draft.draft_id = crypto.getRandomValues(new Uint32Array(4)).join("-");
      }
      setRestoredProcedure((current) => ({ version: (current?.version ?? 0) + 1, draft }));
    } else {
      restoreStylePair(variants, configuration.prompt ?? "");
    }
  }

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
    <details ref={panel} className="family-sources card-comparisons" onToggle={(event) => {
      if (event.currentTarget.open && !loading) void load();
    }}>
      <summary>{historyOnly ? t("Comparaciones guardadas", "Saved comparisons") : t("Comparar respuestas", "Compare replies")}</summary>
      {arrival}
      {loading && <p role="status">{t("Cargando ejemplos y respuestas…", "Loading examples and replies…")}</p>}
      {loadError && (
        <p role="alert">
          {t("No se pudo cargar el material.", "Could not load comparison material.")}{" "}
          <button type="button" className="h-btn h-btn-0" onClick={load}>{t("Reintentar", "Retry")}</button>
        </p>
      )}
      {material && (
        <>
          {sending && <p role="status">{t("Actualizando comparación…", "Updating comparison…")}</p>}
          {sendError && <p role="alert">{sendError}</p>}
          {target && !targetDelivery && <p role="status">{t("Este recibo ya no está disponible.", "This receipt is no longer available.")}</p>}
          {material.deliveries.length > 0 && (
            <section>
              <h4>{t("Comparaciones guardadas", "Saved comparisons")}</h4>
              <ul ref={historyRef} className="family-source-results comparison-history">
                {material.deliveries.map(({ id, operation, receipt, variants, attached, configuration, evaluation, archive_uri, related_receipts, evaluation_name }) => (
                  <li key={id ?? operation + receipt.request_id} id={id ? "comparison-receipt-" + id : undefined}
                    tabIndex={-1} data-request-id={receipt.request_id}>
                    {backToComparisons && target?.id === id && (
                      <button type="button" className="h-btn h-btn-0" onClick={backToComparisons}>
                        {t("Volver a Comparaciones", "Back to Comparisons")}
                      </button>
                    )}
                    <ComparisonResult api={api} path={path} operation={operation} receipt={receipt}
                      deliveryId={id} targetCaseKey={targetDelivery?.id === id ? targetCase?.key : undefined}
                      previousRequestId={targetDelivery?.id === id ? target?.previousRequestId : undefined}
                      evaluation={evaluation} archiveUri={archive_uri} sending={sending} evaluationName={evaluation_name}
                      prepareCases={evaluation && !historyOnly && variants && configuration?.cases && configuration.success
                        ? (keys) => restore(variants, configuration, keys) : undefined}
                      retry={() => deliver(comparisonResumePath(cardId, receipt.request_id), {})} />
                    {targetDelivery?.id === id && target?.caseKey && !targetCase && (
                      <p role="status">{t("Este caso ya no está disponible.", "This case is no longer available.")}</p>
                    )}
                    {operation === "compare_style_pair" && receipt.status === "done" && receipt.result?.uri.startsWith("hoard://atlas/file/") && (
                      attached ? <p>{t("Juicio adjunto a esta ficha.", "Judgment attached to this card.")}</p> : !historyOnly && (
                        <button type="button" className="h-btn" disabled={sending} onClick={() =>
                          deliver(path + "/comparisons/" + encodeURIComponent(receipt.request_id) + "/attach", {}, true)
                        }>{t("Adjuntar juicio a la ficha", "Attach judgment to card")}</button>
                      )
                    )}
                    {related_receipts?.length ? (
                      <div className="family-source-actions">
                        {related_receipts.map((related, index) => (
                          <a key={related.id} className="h-btn h-btn-0" href={comparisonHref(related.id)}>
                            {operation === "compare_style_pair" ? t("Abrir juicio adjunto", "Open attached judgment")
                              : t("Abrir envío original", "Open original delivery")}
                            {related_receipts.length > 1 && " " + (index + 1)}
                          </a>
                        ))}
                      </div>
                    ) : null}
                    {(variants || operation === "attach_style_comparison") && (
                      <ComparisonInputs api={api} requestId={receipt.request_id} variants={variants}
                        ownerReview={operation === "review_style_pair"}
                        attachmentPath={operation === "attach_style_comparison"
                          ? path + "/comparisons/" + encodeURIComponent(receipt.request_id) + "/attached-style-pair"
                          : undefined} />
                    )}
                    {!historyOnly && variants && operation === "review_style_pair" && (
                      <button type="button" className="h-btn h-btn-0" disabled={sending}
                        onClick={() => restoreStylePair(variants, receipt.details?.prompt ?? "")}>
                        {t("Recuperar este par", "Reuse these replies")}
                      </button>
                    )}
                    {!historyOnly && variants && configuration && (
                      <div className="family-source-actions">
                        <button type="button" className="h-btn h-btn-0" disabled={sending} onClick={() => restore(variants, configuration)}>
                          {t("Reutilizar configuración", "Reuse settings")}
                        </button>
                        {evaluation?.cases.some(hasEvaluationIssue) && configuration.cases && (
                          <button type="button" className="h-btn h-btn-0" disabled={sending}
                            onClick={() => restore(variants, configuration, new Set(
                              evaluation.cases.filter(hasEvaluationIssue).map(({ key }) => key),
                            ))}>
                            {t("Repetir casos con incidencias", "Rerun cases with issues")}
                          </button>
                        )}
                      </div>
                    )}
                    {id && <CopyFamilyAddress kind="comparison" id={id} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!historyOnly && <>
            <h4>{t("Ejemplos de estilo de la ficha", "Style examples from this card")}</h4>
            {material.examples.map((example, index) => <blockquote key={index}>{example.excerpt}</blockquote>)}
            <h4 ref={styleHeading} tabIndex={-1}>{t("Respuestas con la misma fuente", "Replies citing the same source")}</h4>
            {missingReply && <p role="status">{t(
              "Falta una respuesta de la configuración guardada. Puedes elegir otro turno.",
              "A reply from the saved settings is unavailable. You can choose another turn.",
            )}</p>}
            {material.replies.length < 2 && (
              <p role="status">{t("Aún faltan respuestas para formar un par.", "More replies are needed to make a pair.")}</p>
            )}
            {material.replies.length > 0 && (
              <>
                <label className="inbox-search">{t("Buscar respuestas", "Find replies")}
                  <input className="h-campo" type="search" value={replyQuery} onChange={(event) => setReplyQuery(event.target.value)}
                    placeholder={t("Pregunta o texto", "Question or text")} />
                </label>
                {matchingIds.size === 0 && <p role="status">{t("No hay respuestas con esa búsqueda.", "No replies match this search.")}</p>}
                <div className="form-two">
                  <ReplyPicker label={t("Respuesta A", "Reply A")} replies={visibleReplies}
                    selected={left} excluded={rightId} choose={(id) => { setMissingReply(false); setLeftId(id); }} />
                  <ReplyPicker label={t("Respuesta B", "Reply B")} replies={visibleReplies}
                    pickerRef={rightPicker} selected={right} excluded={leftId} choose={(id) => { setMissingReply(false); setRightId(id); }} />
                </div>
              </>
            )}
            {left && right && (
              <OwnerStyleReview key={left.id + "/" + right.id} sending={sending} save={(judgment) => deliver(path + "/style-review", {
                ...judgment, left_id: left.id, right_id: right.id, prompt: prompt.trim() || left.question,
              })} />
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
                  <input className="h-campo" ref={promptRef} value={prompt} placeholder={left.question} onChange={(event) => setPrompt(event.target.value)} />
                </label>
                <button type="submit" className="h-btn" disabled={sending || !projectReady}>
                  {t("Comparar estilo en Hyde", "Compare style in Hyde")}
                </button>
              </form>
            )}
            <ProcedureForm
              key={restoredProcedure?.version ?? 0}
              api={api} project={project.uri}
              draft={restoredProcedure?.draft}
              source={material.examples[0].source}
              sending={sending || !projectReady}
              send={(payload) => deliver(path + "/procedure-comparison", { project, ...payload })}
            />
          </>}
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
          <button type="button" className="h-btn" disabled={loading} onClick={load}>
            {loading ? t("Buscando proyectos…", "Loading projects…") : t("Buscar proyectos en Atlas", "Find projects in Atlas")}
          </button>
        )}
        {choices && choices.projects.length > 0 && (
          <label>
            {t("Proyecto de Atlas", "Atlas project")}
            <select className="h-sel" aria-label={t("Proyecto de Atlas", "Atlas project")} value={selected?.ref.uri ?? ""} onChange={(event) => {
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
            <button type="button" className="h-btn h-btn-0" disabled={loading} onClick={load}>{t("Reintentar", "Retry")}</button>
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

function ComparisonInputs({ api, requestId, variants, ownerReview, attachmentPath }: {
  api: API; requestId: string; variants?: Variants; ownerReview: boolean; attachmentPath?: string;
}) {
  const t = useText();
  const [result, setResult] = useState<ComparisonPairInputs>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pair = result?.variants ?? variants;
  const sides = ["left", "right"] as const;

  async function load() {
    setLoading(true);
    setError("");
    try {
      if (attachmentPath) {
        setResult(await api<ComparisonPairInputs>(attachmentPath));
      } else if (variants) {
        const inputs = await Promise.all(sides.map(async (side) => {
          const ref = variants[side];
          if (!ref.uri.startsWith("hoard://dorian/")) return undefined;
          try {
            return await api<SentInput>("/reflection/comparison-input", { request_id: requestId, ref });
          } catch {
            return null;
          }
        }));
        setResult({ variants, inputs: { left: inputs[0], right: inputs[1] } });
      }
    } catch (problem) {
      setError(problem instanceof Error && problem.message === "comparison_pair_unavailable"
        ? t("El archivo del juicio no incluye las dos respuestas.", "The judgment file does not include both replies.")
        : t("No se pudieron leer las respuestas del archivo.", "Could not read the replies from the file."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <details onToggle={(event) => {
      if (event.currentTarget.open && !loading && (attachmentPath
        || sides.some((side) => variants?.[side].uri.startsWith("hoard://dorian/")))) void load();
    }}>
      <summary>{ownerReview || attachmentPath ? t("Ver respuestas comparadas", "View compared replies")
        : t("Ver variantes enviadas", "View sent variants")}</summary>
      {attachmentPath && loading && !pair && <p role="status">{t("Cargando las respuestas…", "Loading replies…")}</p>}
      {error && <div className="family-source-actions">
        <span role="alert">{error}</span>
        <button type="button" className="h-btn" onClick={() => void load()} disabled={loading}>
          {t("Reintentar", "Retry")}
        </button>
      </div>}
      {pair && <div className="form-two comparison-variants">
        {sides.map((side) => {
          const ref = pair[side];
          const input = result?.inputs[side];
          const label = side === "left" ? t("Variante A", "Variant A") : t("Variante B", "Variant B");
          return (
            <section key={side}>
              <h4>{label}</h4>
              <p className="muted">{t("Revisión", "Revision")} <code>{ref.revision}</code></p>
              {ref.locator && <p className="muted">{t("Localizador", "Locator")} <code>{ref.locator}</code></p>}
              {!ref.uri.startsWith("hoard://dorian/") ? (
                <OpenComparisonRef api={api} destination={ref} label={side === "left"
                  ? t("Abrir variante A", "Open variant A") : t("Abrir variante B", "Open variant B")} />
              ) : loading || !result ? (
                <p role="status">{t("Cargando la variante…", "Loading variant…")}</p>
              ) : input ? (
                <>
                  <p>{input.question ?? input.title}</p>
                  <blockquote>{input.text}</blockquote>
                  <a className="h-btn h-btn-0" href={"#" + input.ref.uri.slice("hoard://dorian".length)}>
                    {t("Abrir en Dorian", "Open in Dorian")}
                  </a>
                </>
              ) : <p role="status">{t("Esta revisión ya no está disponible.", "This revision is no longer available.")}</p>}
            </section>
          );
        })}
      </div>}
    </details>
  );
}

function OwnerStyleReview({ sending, save }: { sending: boolean; save: (judgment: Judgment) => Promise<void> }) {
  const t = useText();
  const [chosen, setChosen] = useState<Judgment["chosen"] | "">("");
  const [reason, setReason] = useState("");

  return (
    <details className="family-sources">
      <summary>{t("Anotar mi juicio", "Record my judgment")}</summary>
      <form className="family-source-search" onSubmit={(event) => {
        event.preventDefault();
        if (chosen) void save({ chosen, reason });
      }}>
        <label>{t("Elección", "Choice")}
          <select className="h-sel" required value={chosen} onChange={(event) => setChosen(event.target.value as Judgment["chosen"] | "")}>
            <option value="">{t("Elige una opción", "Choose an option")}</option>
            <option value="left">{t("Respuesta A", "Reply A")}</option>
            <option value="right">{t("Respuesta B", "Reply B")}</option>
            <option value="tie">{t("Empate", "Tie")}</option>
          </select>
        </label>
        <label>{t("Motivo", "Reason")}
          <textarea className="h-campo" value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        <button type="submit" className="h-btn" disabled={sending}>
          {t("Guardar juicio", "Save judgment")}
        </button>
      </form>
    </details>
  );
}

function RefFields({ label, value, change, locator = false, catalogue }: {
  label: string; value: Ref; change: (value: Ref) => void; locator?: boolean;
  catalogue?: { api: API; project: string };
}) {
  const t = useText();
  return (
    <fieldset className="form-two">
      <legend>{label}</legend>
      {catalogue && (
        <ComparisonFiles key={catalogue.project} api={catalogue.api} project={catalogue.project} value={value.uri}
          choose={(ref) => change(ref.uri === value.uri ? { ...ref, locator: value.locator } : ref)} />
      )}
      <label>{t("Dirección", "Address")}
        <input className="h-campo" name="uri" required value={value.uri} onChange={(event) => change({ ...value, uri: event.target.value })} />
      </label>
      <label>{t("Revisión", "Revision")}
        <input className="h-campo" required value={value.revision} onChange={(event) => change({ ...value, revision: event.target.value })} />
      </label>
      {locator && (
        <label>{t("Localizador (opcional)", "Locator (optional)")}
          <input className="h-campo" value={value.locator ?? ""} onChange={(event) => change({
            ...value, locator: event.target.value || undefined,
          })} />
        </label>
      )}
    </fieldset>
  );
}

type ProcedureCase = { key: string; input: Ref; expected: Ref };
type CheckValue = string | number | boolean | null;
type ProcedureCheck = { key: string; field: string; op: string; expected: CheckValue };
type CheckDraft = Omit<ProcedureCheck, "expected"> & { value: string };
type ProcedureFormData = {
  variants: { left: Ref; right: Ref };
  cases: ProcedureCase[];
  success: ProcedureCheck[];
  draft_id?: string;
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

function nextKey(prefix: string, entries: { key: string }[]) {
  let number = entries.length + 1;
  while (entries.some((entry) => entry.key === prefix + number)) number++;
  return prefix + number;
}

function ProcedureForm({ api, project, source, sending, send, draft }: {
  api: API; project: string; source: Ref; sending: boolean;
  send: (payload: ProcedureFormData) => Promise<void>; draft?: ProcedureFormData;
}) {
  const t = useText();
  const [left, setLeft] = useState(draft?.variants.left ?? emptyRef);
  const [right, setRight] = useState(draft?.variants.right ?? emptyRef);
  const [cases, setCases] = useState<ProcedureCase[]>(draft?.cases ?? [{ key: "case-1", input: source, expected: emptyRef }]);
  const [checks, setChecks] = useState<CheckDraft[]>(() => draft?.success.map(({ expected, ...check }) => ({
    ...check, value: typeof expected === "string" && criterionValue(expected) === expected ? expected : JSON.stringify(expected),
  })) ?? [{ key: "result", field: "", op: "eq", value: "" }]);
  const panel = useRef<HTMLDetailsElement>(null);
  const catalogue = /^hoard:\/\/atlas\/project\/.+/.test(project) ? { api, project } : undefined;

  useEffect(() => {
    if (draft && panel.current) {
      panel.current.open = true;
      panel.current.querySelector<HTMLInputElement>('input[name="uri"]')?.focus();
    }
  }, [draft]);

  function updateCase(index: number, patch: Partial<ProcedureCase>) {
    setCases((items) => items.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  function updateCheck(index: number, patch: Partial<CheckDraft>) {
    setChecks((items) => items.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  return (
    <details className="family-sources" ref={panel}>
      <summary>{t("Evaluar procedimientos en Pygmalion", "Evaluate procedures in Pygmalion")}</summary>
      <form className="comparison-procedure-form" onSubmit={(event) => {
        event.preventDefault();
        void send({
          variants: { left, right }, cases,
          success: checks.map(({ value, ...check }) => ({ ...check, expected: criterionValue(value) })),
          draft_id: draft?.draft_id,
        });
      }}>
        {draft?.draft_id && <p role="status">{t("Borrador de repetición de casos.", "Draft for rerunning cases.")}</p>}
        <RefFields label={t("Procedimiento A", "Procedure A")} value={left} change={setLeft} locator catalogue={catalogue} />
        <RefFields label={t("Procedimiento B", "Procedure B")} value={right} change={setRight} locator catalogue={catalogue} />
        {cases.map((item, index) => (
          <fieldset className="comparison-case" key={item.key}>
            <legend>{t("Caso", "Case")} {index + 1}</legend>
            {draft?.draft_id && <span className="muted">{item.key}</span>}
            <RefFields label={t("Entrada", "Input")} value={item.input}
              change={(input) => updateCase(index, { input })} locator catalogue={catalogue} />
            <RefFields label={t("Resultado esperado", "Expected output")} value={item.expected}
              change={(expected) => updateCase(index, { expected })} locator catalogue={catalogue} />
            {cases.length > 1 && <button type="button" className="h-btn h-btn-0" onClick={() =>
              setCases((items) => items.filter((entry) => entry.key !== item.key))
            }>{t("Quitar caso", "Remove case")}</button>}
          </fieldset>
        ))}
        <button type="button" className="h-btn h-btn-0" onClick={() =>
          setCases((items) => [...items, { key: nextKey("case-", items), input: emptyRef, expected: emptyRef }])
        }>{t("Añadir caso", "Add case")}</button>
        {checks.map((check, index) => (
          <fieldset className="form-two" key={check.key}>
            <legend>{t("Criterio de éxito", "Success criterion")}{checks.length > 1 ? " " + (index + 1) : ""}</legend>
            <label>{t("Campo JSON", "JSON field")}
              <input className="h-campo" required value={check.field} placeholder="/status" onChange={(event) => updateCheck(index, { field: event.target.value })} />
            </label>
            <label>{t("Operación", "Operator")}
              <select className="h-sel" value={check.op} onChange={(event) => updateCheck(index, { op: event.target.value })}>
                <option value="eq">{t("Igual a", "Equals")}</option>
                <option value="contains">{t("Contiene", "Contains")}</option>
                <option value="gte">{t("Mayor o igual que", "Greater than or equal to")}</option>
              </select>
            </label>
            <label>{t("Valor esperado", "Expected value")}
              <input className="h-campo" value={check.value} onChange={(event) => updateCheck(index, { value: event.target.value })} />
            </label>
            {checks.length > 1 && <button type="button" className="h-btn h-btn-0" onClick={() =>
              setChecks((items) => items.filter((entry) => entry.key !== check.key))
            }>{t("Quitar criterio", "Remove criterion")}</button>}
          </fieldset>
        ))}
        <button type="button" className="h-btn h-btn-0" onClick={() =>
          setChecks((items) => [...items, { key: nextKey("check-", items), field: "", op: "eq", value: "" }])
        }>{t("Añadir criterio", "Add criterion")}</button>
        <button type="submit" className="h-btn" disabled={sending}>
          {t("Enviar evaluación", "Send evaluation")}
        </button>
      </form>
    </details>
  );
}

function ComparisonResult({ api, path, operation, receipt, deliveryId, targetCaseKey,
  evaluation, archiveUri, sending, retry, prepareCases, previousRequestId, evaluationName }: {
  api: API; path: string; operation: string; receipt: Receipt; evaluation?: Evaluation; archiveUri?: string;
  deliveryId?: string; targetCaseKey?: string; previousRequestId?: string; evaluationName?: string;
  sending: boolean; retry: () => void; prepareCases?: (keys: ReadonlySet<string>) => void;
}) {
  const t = useText();
  const labels = deliveryLabels[operation];
  const heading = evaluationName || (labels ? t(...labels.heading) : t("Comparación", "Comparison"));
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
          <button type="button" className="h-btn" disabled={sending} onClick={retry}>
            {pending ? t("Consultar resultado", "Check result") : t("Reintentar envío", "Retry delivery")}
          </button>
        )}
      </>
    );
  }
  const destination = receipt.details?.comparison?.file ?? receipt.result;
  if (!destination) return null;
  const chosen = receipt.details?.chosen;
  const reason = receipt.details?.reason;
  const canRead = operation === "compare_style_pair" && (!chosen || typeof reason !== "string")
    && destination.uri.startsWith("hoard://atlas/file/");
  const ownerReview = operation === "review_style_pair";
  const externalJudgment = operation === "compare_style_pair";
  const archivePath = ownerReview ? "/archive-style-review" : externalJudgment ? "/archive-style-comparison" : "/archive";
  const receiptPath = path + "/comparisons/" + encodeURIComponent(receipt.request_id);
  return (
    <>
      <h5>{heading}</h5>
      {canRead ? (
        <StyleJudgment key={destination.revision} api={api} path={receiptPath + "/judgment"} />
      ) : chosen && <JudgmentSummary chosen={chosen} reason={reason ?? ""} />}
      {ownerReview ? (
        <details>
          <summary>{t("Ejemplos guardados con el juicio", "Examples saved with the judgment")}</summary>
          {receipt.details?.examples?.map((example, index) => <blockquote key={index}>{example.excerpt}</blockquote>)}
        </details>
      ) : (
        <>
          <OpenComparisonRef api={api} destination={destination} label={openLabel} />
          <p className="muted">{t("Revisión", "Revision")}: {destination.revision}
            {destination.locator && ` · ${destination.locator}`}
          </p>
        </>
      )}
      {ownerReview && <StyleContrast api={api} path={receiptPath + "/style-contrast"} />}
      {(ownerReview || externalJudgment || evaluation) && (
        <ComparisonArchive api={api} path={receiptPath + archivePath} savedUri={archiveUri}
          fileLabel={ownerReview || externalJudgment ? t("Archivar juicio en Kafka", "File judgment in Kafka")
            : t("Archivar evaluación en Kafka", "File evaluation in Kafka")} />
      )}
      {evaluation && <EvaluationProgress api={api} path={receiptPath + "/procedure-progress"}
        deliveryId={deliveryId} previousRequestId={previousRequestId}
        prepareCases={prepareCases} sending={sending}
        renderArchive={(baseline) => <ComparisonArchive key={baseline.request_id} api={api}
          path={receiptPath + "/archive-procedure-progress?previous_request_id=" + encodeURIComponent(baseline.request_id)}
          savedUri={baseline.archive_uri} fileLabel={t("Archivar comparación en Kafka", "File comparison in Kafka")} />}
      />}
      {(evaluation || !!receipt.details?.cases?.length) && (
        <EvaluationResults api={api} deliveryId={deliveryId} targetCaseKey={targetCaseKey}
          prepareCases={prepareCases} sending={sending}
          filePreviewPath={evaluation ? receiptPath + "/procedure-file-preview" : undefined}
          evaluation={evaluation} cases={evaluation?.cases ?? receipt.details?.cases ?? []} />
      )}
    </>
  );
}

export function ComparisonArchive({ api, path, savedUri, fileLabel, openLabel }: {
  api: API; path: string; savedUri?: string; fileLabel: string; openLabel?: string;
}) {
  const t = useText();
  const [created, setCreated] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const destination = savedUri ?? created;

  async function archive() {
    setBusy(true);
    setError(false);
    try {
      const result = await api<{ ok: boolean; uri?: string }>(path, {});
      if (!result.ok || !result.uri) throw Error("not_filed");
      setCreated(result.uri);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="family-source-actions">
      {destination ? <OpenComparisonRef api={api} destination={{ uri: destination }} label={openLabel ?? t("Abrir informe en Kafka", "Open report in Kafka")} /> : (
        <button type="button" className="h-btn" disabled={busy} onClick={() => void archive()}>
          {busy ? t("Archivando informe…", "Filing report…") : fileLabel}
        </button>
      )}
      {created && <span role="status">{t("Informe archivado.", "Report filed.")}</span>}
      {error && <span role="alert">{t("No se pudo archivar el informe.", "Could not file the report.")}</span>}
    </div>
  );
}

function EvaluationResults({ api, evaluation, cases, deliveryId, targetCaseKey, filePreviewPath, prepareCases, sending }: {
  api: API; evaluation?: Evaluation; cases: CaseResult[]; deliveryId?: string;
  targetCaseKey?: string; filePreviewPath?: string; prepareCases?: (keys: ReadonlySet<string>) => void; sending: boolean;
}) {
  const t = useText();
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [caseQuery, setCaseQuery] = useState("");
  const [selectedCases, setSelectedCases] = useState<Set<string>>(() => new Set());

  function selectCase(key: string, checked: boolean) {
    setSelectedCases((selected) => {
      const next = new Set(selected);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }
  const needle = searchText(caseQuery.trim());
  const matches = cases.filter((item) => (!issuesOnly || hasEvaluationIssue(item)) && searchText(item.key).includes(needle));
  const matchingCases = new Set(matches);
  const shown = cases.filter((item) => matchingCases.has(item) || item.key === targetCaseKey);
  const outcome = (passed: boolean | null) => passed === true ? t("cumple", "passes")
    : passed === false ? t("no cumple", "fails") : t("sin resultado", "no result");
  return (
    <>
      {evaluation && (
        <p>
          <strong>{t("A cumple", "A passes")} {evaluation.left_passes} {t("de", "of")} {cases.length}</strong>
          {", "}
          <strong>{t("B cumple", "B passes")} {evaluation.right_passes} {t("de", "of")} {cases.length}</strong>
          {evaluation.unreported > 0 && (
            <span>, {t("Casos sin resultado", "Cases missing an outcome")} {evaluation.unreported}</span>
          )}
        </p>
      )}
      {cases.length > 0 && <div className="family-source-actions">
        <label className="inbox-search">{t("Buscar casos", "Find cases")}
          <input className="h-campo" type="search" value={caseQuery} onChange={(event) => setCaseQuery(event.target.value)} />
        </label>
        <button type="button" className="h-btn h-btn-0" aria-pressed={issuesOnly} onClick={() => setIssuesOnly((only) => !only)}>
          {t("Solo incidencias", "Issues only")}
        </button>
      </div>}
      {prepareCases && selectedCases.size > 0 && (
        <div className="family-source-actions">
          <span role="status">{t("Casos seleccionados", "Selected cases")} {selectedCases.size}</span>
          <button type="button" className="h-btn" disabled={sending} onClick={() => prepareCases(selectedCases)}>
            {t("Preparar casos seleccionados", "Prepare selected cases")}
          </button>
        </div>
      )}
      {matches.length === 0 && <p role="status">{!cases.length ? t("No hay casos guardados.", "No cases have been saved.")
        : needle ? t("No hay casos que coincidan con la búsqueda.", "No cases match the search.")
          : t("No hay incidencias.", "No issues.")}</p>}
      {shown.length > 0 && <ul className="family-source-results">
        {shown.map((item) => (
          <li key={item.key} id={deliveryId ? caseElementId(deliveryId, item.key) : undefined} tabIndex={-1}>
            <p><strong>{item.key}</strong> · A {outcome(item.left_pass)} · B {outcome(item.right_pass)}</p>
            {!matchingCases.has(item) && <p className="muted">{t("Caso abierto por enlace.", "Case opened from a link.")}</p>}
            <div className="family-source-actions">
              {prepareCases && <label className="evaluation-case-check">
                <input className="h-cas" type="checkbox" checked={selectedCases.has(item.key)} disabled={sending}
                  aria-label={t("Seleccionar caso", "Select case") + " " + item.key}
                  onChange={(event) => selectCase(item.key, event.target.checked)} />
                {t("Seleccionar", "Select")}
              </label>}
              {item.left_output && <OpenComparisonRef api={api} destination={item.left_output} label={t("Abrir salida A", "Open output A")} />}
              {item.right_output && <OpenComparisonRef api={api} destination={item.right_output} label={t("Abrir salida B", "Open output B")} />}
              {deliveryId && <CopyFamilyAddress kind="comparison" id={deliveryId} locator={"case:" + item.key}
                label={t("Copiar dirección del caso", "Copy case address")} />}
            </div>
            {filePreviewPath && <EvaluationFilePreview api={api} path={filePreviewPath} caseKey={item.key} files={item} />}
            {item.input && item.expected && <details>
              <summary>{t("Datos del caso", "Case references")}</summary>
              <div className="family-source-actions">
                <OpenComparisonRef api={api} destination={item.input} label={t("Abrir entrada", "Open input")} />
                <OpenComparisonRef api={api} destination={item.expected} label={t("Abrir resultado esperado", "Open expected output")} />
              </div>
            </details>}
          </li>
        ))}
      </ul>}
    </>
  );
}

function JudgmentSummary({ chosen, reason }: Judgment) {
  const t = useText();
  const choices = { left: t("Respuesta A", "Reply A"), right: t("Respuesta B", "Reply B"), tie: t("Empate", "Tie") };
  return <p className="comparison-judgment"><strong>{choices[chosen]}</strong>{reason && <>, {reason}</>}</p>;
}

function StyleContrast({ api, path }: { api: API; path: string }) {
  const t = useText();
  const [contrast, setContrast] = useState<StyleContrastResult>();
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const external = contrast?.external;

  async function load(requestId = "") {
    setSelected(requestId);
    setLoading(true);
    setError(false);
    try {
      const result = await api<StyleContrastResult>(path +
        (requestId ? "?external_request_id=" + encodeURIComponent(requestId) : ""));
      setContrast(result);
      setSelected(result.external?.request_id ?? "");
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <details onToggle={(event) => {
      if (event.currentTarget.open && !contrast && !error && !loading) void load();
    }}>
      <summary>{t("Contrastar con un juicio externo", "Compare with an external judgment")}</summary>
      {contrast && contrast.matches.length > 1 && (
        <label>
          {t("Juicio externo", "External judgment")}
          <select className="h-sel" value={selected} disabled={loading} onChange={(event) => void load(event.target.value)}>
            {contrast.matches.map((item, index) => (
              <option key={item.request_id} value={item.request_id}>
                {index + 1}. {item.prompt || t("Juicio externo", "External judgment")}
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && <p role="status">{t("Leyendo los juicios…", "Reading judgments…")}</p>}
      {!loading && !error && contrast?.matches.length === 0 &&
        <p>{t("No hay juicios externos de estas respuestas.", "There are no external judgments for these replies.")}</p>}
      {!loading && !error && contrast && external && (
        <>
          <div className="form-two">
            <div>
              <strong>{t("Tu juicio", "Your judgment")}</strong>
              {contrast.owner.prompt && <p>{contrast.owner.prompt}</p>}
              <JudgmentSummary {...contrast.owner} />
            </div>
            <div>
              <strong>{t("Juicio externo", "External judgment")}</strong>
              {external.prompt && <p>{external.prompt}</p>}
              {external.chosen && <JudgmentSummary chosen={external.chosen} reason={external.reason ?? ""} />}
              <a className="h-btn h-btn-0" href={comparisonHref(external.id)}>
                {t("Abrir recibo externo", "Open external receipt")}
              </a>
            </div>
          </div>
          {external.reversed &&
            <p className="muted">{t("El juicio externo recibió las respuestas en orden inverso.",
              "The external judgment received the replies in reverse order.")}</p>}
          {contrast.agreement !== undefined &&
            <p role="status">{contrast.agreement ? t("La elección coincide.", "The choices agree.")
              : t("La elección difiere.", "The choices differ.")}</p>}
        </>
      )}
      {!loading && (error || external?.error) && (
        <div className="family-source-actions">
          <span role="alert">{t("No se pudo leer el juicio externo.", "Could not read the external judgment.")}</span>
          <button type="button" className="h-btn" onClick={() => void load(selected)}>
            {t("Reintentar", "Retry")}
          </button>
        </div>
      )}
    </details>
  );
}

function StyleJudgment({ api, path }: { api: API; path: string }) {
  const t = useText();
  const [judgment, setJudgment] = useState<Judgment>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      setJudgment(await api<Judgment>(path));
    } catch (problem) {
      setError(problem instanceof Error && problem.message === "comparison_revision_unavailable"
        ? t("La revisión del archivo del juicio ya no está disponible.", "This revision of the judgment file is no longer available.")
        : t("No se pudo leer el juicio. Puedes abrir el archivo original.", "Could not read the judgment. You can open the original file."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div aria-live="polite">
      {judgment ? <JudgmentSummary {...judgment} /> : (
        <button type="button" className="h-btn" disabled={loading} onClick={() => void load()}>
          {loading ? t("Leyendo el juicio…", "Reading judgment…") : t("Ver juicio aquí", "Read judgment here")}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function OpenComparisonRef({ api, destination, label }: { api: API; destination: Pick<Ref, "uri" | "locator">; label: string }) {
  const t = useText();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      <button type="button" className="h-btn" disabled={opening} onClick={async () => {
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

function ReplyPicker({ label, replies, selected, excluded, choose, pickerRef }: {
  label: string; replies: Reply[]; selected?: Reply; excluded: string; choose: (id: string) => void;
  pickerRef?: RefObject<HTMLSelectElement | null>;
}) {
  const t = useText();
  return (
    <div>
      <label>
        {label}
        <select className="h-sel" ref={pickerRef} value={selected?.id ?? ""} onChange={(event) => choose(event.target.value)}>
          <option value="">{t("Elige una respuesta", "Choose a reply")}</option>
          {replies.map((reply) => (
            <option key={reply.id} value={reply.id} disabled={reply.id === excluded}>
              {reply.question.slice(0, 70)}, {reply.text.slice(0, 50)}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <>
          <p>{selected.text}</p>
          <p className="muted">{selected.direct ? t("Cita esta ficha", "Cites this card")
            : t("Cita otra ficha de la misma fuente", "Cites another item from the same source")}</p>
          <a className="h-btn h-btn-0" href={`#/turn/${encodeURIComponent(selected.id)}`}>
            {t("Abrir turno", "Open turn")}
          </a>
        </>
      )}
    </div>
  );
}
