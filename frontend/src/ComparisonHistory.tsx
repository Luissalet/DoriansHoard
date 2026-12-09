import { useEffect, useState } from "react";
import { deliveryLabels } from "./comparison-labels";
import { API, searchText, useText } from "./shared";

type DeliveryStatus = "pending" | "failed" | "done";
type Delivery = {
  id: string;
  card_id: string;
  card_title: string;
  operation: string;
  receipt: { status: DeliveryStatus };
};

const states: Record<DeliveryStatus, [string, string]> = {
  pending: ["Pendiente", "Pending"],
  failed: ["Fallida", "Failed"],
  done: ["Completada", "Completed"],
};

export function ComparisonHistory({ api }: { api: API }) {
  const t = useText();
  const [deliveries, setDeliveries] = useState<Delivery[]>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState(false);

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

  const needle = searchText(query.trim());
  const matches = (deliveries ?? []).map((item) => ({
    ...item, title: t(...(deliveryLabels[item.operation]?.heading ?? ["Comparación", "Comparison"])),
  })).filter((item) => (!status || item.receipt.status === status)
    && searchText(item.card_title + " " + item.title).includes(needle));

  return (
    <section className="comparison-overview" aria-label={t("Comparaciones guardadas", "Saved comparisons")}>
      {loadError ? (
        <p role="alert">
          {t("No se pudieron cargar las comparaciones.", "Could not load comparisons.")}{" "}
          <button type="button" className="text-button" onClick={() => setReload((count) => count + 1)}>
            {t("Reintentar", "Retry")}
          </button>
        </p>
      ) : deliveries === undefined ? (
        <p role="status">{t("Cargando comparaciones…", "Loading comparisons…")}</p>
      ) : deliveries.length === 0 ? (
        <p role="status">{t("Todavía no hay comparaciones guardadas.", "No comparisons have been saved yet.")}</p>
      ) : (
        <>
          <div className="family-source-search">
            <label>{t("Buscar por ficha o tipo", "Search by card or type")}
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <label>{t("Estado", "Status")}
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">{t("Todos los estados", "All statuses")}</option>
                {Object.entries(states).map(([key, label]) => <option value={key} key={key}>{t(...label)}</option>)}
              </select>
            </label>
          </div>
          {matches.length === 0 && <p role="status">{t("No hay comparaciones con estos filtros.", "No comparisons match these filters.")}</p>}
          {matches.length > 0 && (
            <ul className="family-source-results">
              {matches.map((item) => (
                <li key={item.id}>
                  <h3>{item.card_title}</h3>
                  <p>{item.title} · {t(...states[item.receipt.status])}</p>
                  <div className="family-source-actions">
                    <a className="text-button" href={"#/comparison/" + encodeURIComponent(item.id)}>{t("Abrir recibo", "Open receipt")}</a>
                    <a className="text-button" href={"#/card/" + encodeURIComponent(item.card_id)}>{t("Abrir ficha", "Open card")}</a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
