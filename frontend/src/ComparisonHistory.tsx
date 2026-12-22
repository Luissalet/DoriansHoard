import { Frame } from "./Shell";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ComparisonArchive, comparisonResumePath, OpenComparisonRef, type Receipt, type Ref } from "./CardComparisons";
import { deliveryLabels } from "./comparison-labels";
import { comparisonHref } from "./open-uri";
import { API, searchText, useText } from "./shared";

type DeliveryStatus = Receipt["status"];
type Delivery = {
  id: string;
  card_id: string;
  card_title: string;
  operation: string;
  receipt: Receipt;
  destination?: Ref | null;
  case_counts?: Receipt["case_counts"];
  case_keys?: string[];
  evaluation_name?: string;
  archive_uri?: string;
  archived_contrasts?: { previous_request_id: string; archive_uri: string; ref: Ref; previous_name?: string }[];
};

const states: Record<DeliveryStatus, [string, string]> = {
  pending: ["Pendiente", "Pending"],
  failed: ["Ha fallado", "Failed"],
  done: ["Completada", "Completed"],
};
const priority: Record<DeliveryStatus, number> = { pending: 0, failed: 1, done: 2 };

export type ComparisonLocation = { caseKey?: string; previousRequestId?: string };
type OpenReceipt = (id: string, location?: ComparisonLocation) => void;

export type ComparisonFilters = { query: string; status: string; issuesOnly: boolean; archivedOnly: boolean };

export function ComparisonHistory({ title, above, api, filters, changeFilters, openReceipt, focusId, onFocusRestored }: {
  title: string; above: ReactNode; api: API; filters: ComparisonFilters; changeFilters: (next: ComparisonFilters) => void;
  openReceipt: OpenReceipt; focusId?: string; onFocusRestored: () => void;
}) {
  const t = useText();
  const [deliveries, setDeliveries] = useState<Delivery[]>();
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const { query, status, issuesOnly, archivedOnly } = filters;

  useEffect(() => {
    let active = true;
    setLoadError(false);
    setDeliveries(undefined);
    api<{ deliveries: Delivery[] }>("/reflection/comparisons").then(
      (data) => { if (active) setDeliveries(data.deliveries); },
      () => { if (active) setLoadError(true); },
    );
    return () => { active = false; };
  }, [api, reload]);

  useEffect(() => {
    if (!focusId || !deliveries) return;
    (document.getElementById("comparison-list-" + focusId) ?? search.current)?.focus();
    onFocusRestored();
  }, [deliveries, focusId, onFocusRestored]);

  const needle = searchText(query.trim());
  const matches = (deliveries ?? []).map((item) => ({
    ...item, title: t(...(deliveryLabels[item.operation]?.heading ?? ["Comparación", "Comparison"])),
    matchingCases: needle ? (item.case_keys ?? []).filter((key) => searchText(key).includes(needle)) : [],
  })).filter((item) => (!status || item.receipt.status === status)
    && (!issuesOnly || (item.case_counts?.issues ?? 0) > 0)
    && (!archivedOnly || !!item.archived_contrasts?.length)
    && (item.matchingCases.length > 0 || searchText([item.evaluation_name, item.card_title, item.title].join(" ")).includes(needle)))
    .sort((left, right) => priority[left.receipt.status] - priority[right.receipt.status]);

  function updateReceipt(item: Delivery, receipt: Receipt) {
    setDeliveries((current) => current?.map((row) => row.id === item.id ? {
      ...row, receipt, destination: receipt.details?.comparison?.file ?? receipt.result,
      case_counts: receipt.case_counts,
    } : row));
    setNotice(t("Estado actualizado", "Status updated") + ", " + item.card_title + ", " + t(...states[receipt.status]));
  }

  return (
    <Frame title={title} tools={!!deliveries?.length && !loadError && (
      <>
        <input className="h-campo d-grow" ref={search} type="search" value={query} aria-label={t("Buscar por nombre, ficha, tipo o caso", "Search by name, card, type or case")}
          placeholder={t("Nombre, ficha, tipo o caso", "Name, card, type or case")}
          onChange={(event) => changeFilters({ ...filters, query: event.target.value })} />
        <select className="h-sel d-pick" aria-label={t("Estado", "Status")} value={status} onChange={(event) => changeFilters({ ...filters, status: event.target.value })}>
          <option value="">{t("Todos los estados", "All statuses")}</option>
          {Object.entries(states).map(([key, label]) => <option value={key} key={key}>{t(...label)}</option>)}
        </select>
        <button type="button" className="h-btn" aria-pressed={issuesOnly}
          onClick={() => changeFilters({ ...filters, issuesOnly: !issuesOnly })}>
          {t("Con incidencias", "With issues")}
        </button>
        <button type="button" className="h-btn" aria-pressed={archivedOnly}
          onClick={() => changeFilters({ ...filters, archivedOnly: !archivedOnly })}>
          {t("Con contrastes archivados", "With archived comparisons")}
        </button>
      </>
    )}>
    {above}
    <section className="comparison-overview" aria-label={t("Comparaciones guardadas", "Saved comparisons")}>
      {loadError ? (
        <p role="alert">
          {t("No se pudieron cargar las comparaciones.", "Could not load comparisons.")}{" "}
          <button type="button" className="h-btn h-btn-0" onClick={() => setReload((count) => count + 1)}>
            {t("Reintentar", "Retry")}
          </button>
        </p>
      ) : deliveries === undefined ? (
        <p className="d-none" role="status">{t("Cargando comparaciones…", "Loading comparisons…")}</p>
      ) : deliveries.length === 0 ? (
        <p className="d-none" role="status">{t("Todavía no hay comparaciones guardadas.", "No comparisons have been saved yet.")}</p>
      ) : (
        <>
          {notice && <p className="family-sr-only" role="status">{notice}</p>}
          {matches.length === 0 && <p className="d-none" role="status">{t("No hay comparaciones con estos filtros.", "No comparisons match these filters.")}</p>}
          {matches.length > 0 && (
            <ul className="family-source-results">
              {matches.map((item) => <ComparisonHistoryRow key={item.id} api={api} item={item}
                update={updateReceipt} openReceipt={openReceipt} saveName={(name) => {
                  setDeliveries((current) => current?.map((row) => row.id === item.id ? { ...row, evaluation_name: name } : row));
                }} />)}
            </ul>
          )}
        </>
      )}
    </section>
    </Frame>
  );
}

function ComparisonHistoryRow({ api, item, update, openReceipt, saveName }: {
  api: API; item: Delivery & { title: string; matchingCases: string[] }; update: (item: Delivery, receipt: Receipt) => void;
  openReceipt: OpenReceipt; saveName: (name: string) => void;
}) {
  const t = useText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const { receipt, destination } = item;
  const pending = receipt.status === "pending";
  const canRetry = receipt.status === "failed" && receipt.retryable;
  const resultLabel: [string, string] = deliveryLabels[item.operation]?.open ?? ["Abrir resultado", "Open result"];

  function followReceipt(event: MouseEvent<HTMLAnchorElement>, location?: ComparisonLocation) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    openReceipt(item.id, location);
  }

  async function check() {
    setBusy(true);
    setError(false);
    try {
      const current = await api<Receipt>(comparisonResumePath(item.card_id, receipt.request_id), {});
      update(item, current);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li id={"comparison-list-" + item.id} tabIndex={-1}>
      <h3>{item.evaluation_name || item.card_title}</h3>
      {item.evaluation_name && <p className="muted">{item.card_title}</p>}
      <p>{item.title}, {t(...states[receipt.status])}</p>
      {item.case_counts && (
        <p>{t("Casos con incidencias", "Cases with issues")} {item.case_counts.issues} {t("de", "of")} {item.case_counts.cases}</p>
      )}
      <div className="family-source-actions">
        {(pending || canRetry) && (
          <button type="button" className="h-btn" disabled={busy} onClick={() => void check()}>
            {busy ? t("Consultando…", "Checking…")
              : pending ? t("Consultar resultado", "Check result") : t("Reintentar envío", "Retry delivery")}
          </button>
        )}
        {receipt.status === "done" && destination && <OpenComparisonRef api={api} destination={destination} label={t(...resultLabel)} />}
        <a className="h-btn h-btn-0" href={comparisonHref(item.id)}
          onClick={(event) => followReceipt(event)}>{t("Abrir recibo", "Open receipt")}</a>
        <a className="h-btn h-btn-0" href={"#/card/" + encodeURIComponent(item.card_id)}>{t("Abrir ficha", "Open card")}</a>
      </div>
      {receipt.status === "done" && item.matchingCases.length > 0 && <div className="family-source-actions">
        {item.matchingCases.map((caseKey) => (
          <a className="h-btn h-btn-0" key={caseKey} href={comparisonHref(item.id, caseKey)}
            onClick={(event) => followReceipt(event, { caseKey })}>
            {t("Abrir caso", "Open case")}: {caseKey}
          </a>
        ))}
      </div>}
      {item.operation === "evaluate_procedure_pair" && receipt.status === "done" && (
        <ComparisonArchive api={api} savedUri={item.archive_uri}
          path={"/reflection/cards/" + encodeURIComponent(item.card_id) + "/comparisons/" + encodeURIComponent(receipt.request_id) + "/archive"}
          fileLabel={t("Archivar evaluación en Kafka", "File evaluation in Kafka")}
          openLabel={t("Abrir informe de evaluación en Kafka", "Open evaluation report in Kafka")} />
      )}
      {item.operation === "evaluate_procedure_pair" &&
        <EvaluationNameEditor api={api} item={item} saved={saveName} />}
      {!!item.archived_contrasts?.length && <details>
        <summary>{t("Contrastes archivados", "Archived comparisons")}: {item.archived_contrasts.length}</summary>
        {item.archived_contrasts.map(({ previous_request_id, archive_uri, previous_name }, index, contrasts) => (
          <div className="family-source-actions" key={previous_request_id}>
            <a className="h-btn h-btn-0" href={comparisonHref(item.id, undefined, previous_request_id)}
              onClick={(event) => followReceipt(event, { previousRequestId: previous_request_id })}>
              {t("Abrir contraste", "Open comparison")}
              {previous_name ? ", " + previous_name : contrasts.length > 1 && " " + (index + 1)}
            </a>
            <OpenComparisonRef api={api} destination={{ uri: archive_uri }}
              label={t("Abrir informe en Kafka", "Open report in Kafka")} />
          </div>
        ))}
      </details>}
      {error && <p role="alert">{t("No se pudo actualizar este envío.", "Could not update this delivery.")}</p>}
    </li>
  );
}


function EvaluationNameEditor({ api, item, saved }: { api: API; item: Delivery; saved: (name: string) => void }) {
  const t = useText();
  const [name, setName] = useState(item.evaluation_name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const path = "/reflection/cards/" + encodeURIComponent(item.card_id) + "/comparisons/" +
    encodeURIComponent(item.receipt.request_id) + "/evaluation-name";

  async function save() {
    setBusy(true);
    setError(false);
    try {
      const result = await api<{ evaluation_name: string }>(path, { name });
      setName(result.evaluation_name);
      saved(result.evaluation_name);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details>
      <summary>{item.evaluation_name ? t("Cambiar nombre", "Rename evaluation") : t("Poner nombre", "Name evaluation")}</summary>
      <form className="family-source-search" onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}>
        <label>{t("Nombre de la evaluación", "Evaluation name")}
          <input className="h-campo" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="submit" className="h-btn" disabled={busy}>{t("Guardar nombre", "Save name")}</button>
      </form>
      {error && <p role="alert">{t("No se pudo guardar el nombre.", "Could not save the name.")}</p>}
    </details>
  );
}
