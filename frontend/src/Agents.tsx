import { Frame } from "./Shell";
import { useEffect, useState } from "react";
import {
  Cable,
  RefreshCw,
  Download,
  KeyRound,
  Pause,
  Play,
  Trash2,
  Check,
  X,
} from "lucide-react";
import { API, Source, useText } from "./shared";
import { refreshOpenViews } from "./copilot-context";
import { FamilySources } from "./FamilySources";
import { FamilyText } from "./Family";

type Grant = {
  id: string;
  name: string;
  scopes: string[];
  expires_at: string;
  revoked: boolean;
  expired: boolean;
};
type Update = {
  id: string;
  title: string;
  text: string;
  kind: string;
  source_reference: string;
  agent_name: string;
  state: string;
  created_at: string;
};
type Hub = {
  enabled: boolean;
  grants: Grant[];
  updates: Update[];
  audit: {
    seq: number;
    action: string;
    outcome: string;
    created_at: string;
    agent_id: string | null;
  }[];
};
const scopeCopy: [string, string, string, string, string][] = [
  [
    "reflection.read",
    "Consultar el reflejo",
    "Read the reflection",
    "Retrato y recuerdos revisados, incluidas expresiones y criterios. No concede acceso a conversaciones.",
    "Portrait and reviewed memories, including expression and criteria. Does not grant conversation access.",
  ],
  [
    "persona.owner.read",
    "Consultar mi ficha privada",
    "Read my private persona sheet",
    "Rasgos y citas autorizados para conversaciones contigo. Los permisos para terceros se conceden aparte.",
    "Traits and quotes authorised for conversations with you. Third-party access is granted separately.",
  ],
  [
    "persona.third_party.read",
    "Consultar la ficha para terceros",
    "Read the third-party persona sheet",
    "Solo rasgos y citas que hayas autorizado para compartir con otras personas.",
    "Only traits and quotes you authorised for sharing with other people.",
  ],
  [
    "context.read",
    "Consultar contexto",
    "Read context",
    "Declaraciones confirmadas y aportaciones aceptadas.",
    "Confirmed statements and accepted reports.",
  ],
  [
    "updates.write",
    "Aportar novedades",
    "Submit updates",
    "Siempre pasan por tu bandeja de revisión.",
    "Always sent to your review inbox.",
  ],
  [
    "evidence.read",
    "Leer fuentes completas",
    "Read complete sources",
    "Incluye texto original que aún no has revisado.",
    "Includes original text you may not have reviewed.",
  ],
  [
    "lab.run",
    "Proponer actividades",
    "Propose activities",
    "Prepara pruebas; la respuesta sigue siendo tuya.",
    "Sets up trials; you still provide the answer.",
  ],
];

const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function Agents({
  personal,
  api,
  busy,
  act,
}: {
  personal: boolean;
  api: API;
  busy: boolean;
  act: (f: () => Promise<void>) => Promise<void>;
}) {
  const t = useText();
  const [hub, setHub] = useState<Hub | null>(null),
    [name, setName] = useState(""),
    [days, setDays] = useState(30);
  const [scopes, setScopes] = useState(["context.read", "updates.write"]);
  const [config, setConfig] = useState<object | null>(null),
    [filter, setFilter] = useState("pending"),
    [deleting, setDeleting] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [knowledge, setKnowledge] = useState<string>();
  useEffect(() => {
    if (!personal) return;
    let active = true;
    api<Record<string, string>>("/settings").then((settings) => {
      if (active) setKnowledge(settings["knowledge.backend"]);
    }).catch(() => { if (active) setKnowledge(""); });
    return () => { active = false; };
  }, [api, personal]);
  const [filed, setFiled] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const refresh = async () => {
    setHub(await api<Hub>("/agents"));
    setLoadError(false);
  };
  useEffect(() => {
    let live = true;
    const load = () =>
      api<Hub>("/agents")
        .then((data) => {
          if (live) {
            setHub(data);
            setLoadError(false);
          }
        })
        .catch(() => {
          if (live) setLoadError(true);
        });
    load();
    const timer = setInterval(load, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  const change = (fn: () => Promise<unknown>) =>
    act(async () => {
      await fn();
      await refresh();
    });
  const fileReport = (update: Update) =>
    act(async () => {
      const source = await api<Source>("/sources", {
        title: update.title,
        text: update.text + "\n\n" + update.source_reference,
        kind: "assistant",
        author: update.agent_name,
      });
      await refreshOpenViews();
      setFiled((sources) => ({ ...sources, [update.id]: source.id }));
    });
  const saveFile = (data: object, filename: string) => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const stateLabel = (state: string) =>
    ({
      pending: t("Por revisar", "To review"),
      accepted: t("Aceptada", "Accepted"),
      rejected: t("Rechazada", "Rejected"),
    })[state] || state;
  const kindLabel = (kind: string) =>
    ({
      reported_quote: t(
        "Cita comunicada por una IA",
        "Quote reported by an AI",
      ),
      inference: t("Inferencia de una IA", "AI inference"),
      update: t("Novedad de una IA", "AI update"),
    })[kind] || kind;
  const matches = fold(query.trim());
  const reports = hub?.updates.filter((report) =>
    (filter === "all" || report.state === filter) &&
    (!matches || fold([report.title, report.text, report.agent_name, report.source_reference].join("\n")).includes(matches)),
  ) ?? [];
  return (
    <Frame title={t("Conexiones IA", "AI connections")} tools={hub && (
      <>
        <input className="h-campo d-grow" type="search" aria-label={t("Buscar en la bandeja", "Search the inbox")}
          placeholder={t("Buscar en la bandeja", "Search the inbox")} value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="h-seg" role="group" aria-label={t("Estado de novedades", "Update status")}>
          {["pending", "accepted", "rejected", "all"].map((state) => (
            <button type="button" key={state} aria-pressed={filter === state} onClick={() => setFilter(state)}>
              {state === "all" ? t("Todas", "All") : stateLabel(state)}
            </button>
          ))}
        </div>
        <button type="button" className="h-btn h-btn-0 d-last" disabled={busy} onClick={() => act(refresh)}>
          <RefreshCw size={15} />{t("Actualizar", "Refresh")}
        </button>
      </>
    )}>
    <div className="agents-page">
      {loadError && (
        <p role="alert">
          {t(
            "No se ha podido actualizar la bandeja.",
            "Could not refresh the inbox.",
          )}
        </p>
      )}
      {!hub ? (
        loadError ? (
          <button onClick={() => act(refresh)} className="h-btn">
            {t("Reintentar", "Retry")}
          </button>
        ) : <p role="status">{t("Cargando la bandeja…", "Loading the inbox…")}</p>
      ) : (
        <>
          <section className="h-aviso agent-access" data-paused={hub.enabled ? undefined : ""} aria-labelledby="access-heading">
            <div>
              <h2 id="access-heading">
                {hub.enabled
                  ? t("Conexiones habilitadas", "Connections enabled")
                  : t("Conexiones en pausa", "Connections paused")}
              </h2>
            </div>
            <button
              className="h-btn"
              disabled={busy}
              onClick={() =>
                change(() => api("/agents/switch", { enabled: !hub.enabled }))
              }
            >
              {hub.enabled ? <Pause size={17} /> : <Play size={17} />}{" "}
              {hub.enabled
                ? t("Pausar todas", "Pause all")
                : t("Habilitar conexiones", "Enable connections")}
            </button>
          </section>
          <div className="d-two agents-layout">
            <div className="agent-inbox">
              <div className="agent-title-row">
                <h2>
                  {t("Bandeja de novedades", "Updates inbox")}{" "}
                  <span className="muted">
                    {hub.updates.filter((u) => u.state === "pending").length}
                  </span>
                </h2>
              </div>
              {reports.length === 0 ? (
                <div className="h-vacio">
                  <h3>
                    {matches ? t("Sin aportaciones que coincidan", "No matching reports") : filter === "pending"
                      ? t("Todo al día", "All caught up")
                      : t(
                          "Todavía no hay aportaciones aquí",
                          "No reports here yet",
                        )}
                  </h3>
                </div>
              ) : (
                reports.map((u) => (
                    <article className="agent-update" key={u.id}>
                      <div className="agent-meta">
                        <span>{u.agent_name}</span>
                        <time dateTime={u.created_at}>
                          {new Date(u.created_at).toLocaleDateString(
                            t("es-ES", "en-GB"),
                          )}
                        </time>
                      </div>
                      <h3>{u.title}</h3>
                      <span className="h-ins">
                        {kindLabel(u.kind)}
                      </span>
                      <p className="agent-original">{u.text}</p>
                      <details>
                        <summary>{t("Ver procedencia", "View origin")}</summary>
                        <p className="agent-original"><FamilyText text={u.source_reference} /></p>
                      </details>
                      <div className="agent-actions">
                        {u.state === "pending" && (
                          <button
                            title={t("La verán también las demás IA autorizadas", "Other authorised AI will see it too")}
                            className="h-btn h-btn-1"
                            disabled={busy}
                            onClick={() =>
                              change(() =>
                                api("/agents/updates/" + u.id + "/review", {
                                  state: "accepted",
                                }),
                              )
                            }
                          >
                            <Check size={16} />
                            {t("Aceptar aportación", "Accept report")}
                          </button>
                        )}
                        {u.state !== "rejected" && (
                          <button
                            className="h-btn"
                            disabled={busy}
                            onClick={() =>
                              change(() =>
                                api("/agents/updates/" + u.id + "/review", {
                                  state: "rejected",
                                }),
                              )
                            }
                          >
                            <X size={16} />
                            {u.state === "accepted"
                              ? t("Retirar del contexto", "Remove from context")
                              : t("Rechazar", "Reject")}
                          </button>
                        )}
                        {filed[u.id] ? (
                          <a className="h-btn h-btn-0" href={`#/source/${encodeURIComponent(filed[u.id])}`}>
                            {t("Abrir fuente guardada", "Open saved source")}
                          </a>
                        ) : (
                          <button
                            className="h-btn"
                            disabled={busy}
                            onClick={() => fileReport(u)}
                          >
                            {t("Guardar en el archivo", "Save to archive")}
                          </button>
                        )}
                        <button
                          className="h-btn h-btn-0 h-btn-x"
                          disabled={busy}
                          onClick={() => setDeleting(u.id)}
                        >
                          <Trash2 size={15} />
                          {t("Eliminar", "Delete")}
                        </button>
                      </div>
                      {deleting === u.id && (
                        <div className="inline-confirm">
                          <p>
                            {t(
                              "Se eliminará esta aportación del equipo. Las copias que otra IA ya haya recibido no se pueden retirar desde aquí.",
                              "This report will be deleted from this device. Copies already received by another AI cannot be withdrawn here.",
                            )}
                          </p>
                          <button
                            disabled={busy}
                            className="h-btn h-btn-x h-lleno"
                            onClick={() =>
                              change(async () => {
                                await api(
                                  "/agents/updates/" + u.id,
                                  undefined,
                                  "DELETE",
                                );
                                setDeleting(null);
                              })
                            }
                          >
                            {t(
                              "Eliminar definitivamente",
                              "Delete permanently",
                            )}
                          </button>
                          <button type="button" className="h-btn" onClick={() => setDeleting(null)}>
                            {t("Cancelar", "Cancel")}
                          </button>
                        </div>
                      )}
                    </article>
                  ))
              )}
              <details className="agent-history">
                <summary>{t("Actividad reciente", "Recent activity")}</summary>
                {hub.audit.length === 0 ? (
                  <p>{t("Sin actividad aún.", "No activity yet.")}</p>
                ) : (
                  <ul>
                    {hub.audit.map((a) => (
                      <li key={a.seq}>
                        <time>
                          {new Date(a.created_at).toLocaleTimeString(
                            t("es-ES", "en-GB"),
                          )}
                        </time>
                        <span>
                          {a.agent_id
                            ? (hub.grants.find((g) => g.id === a.agent_id)
                                ?.name ?? t("IA", "AI"))
                            : t("Tú", "You")}{" "}
                          <code>{a.action}</code>
                        </span>
                        <span>
                          {a.outcome === "ok"
                            ? t("Completada", "Completed")
                            : t("Bloqueada", "Blocked")}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  className="h-btn h-btn-0"
                  disabled={busy}
                  onClick={() =>
                    act(async () =>
                      saveFile(
                        await api("/agents/export"),
                        "Dorian-AI-reports.json",
                      ),
                    )
                  }
                >
                  <Download size={15} />
                  {t(
                    "Exportar aportaciones y registro",
                    "Export reports and activity",
                  )}
                </button>
              </details>
            </div>
            <aside
              className="agent-connections"
              aria-labelledby="connections-heading"
            >
              <h2 id="connections-heading">
                {t("Conectar una IA", "Connect an AI")}
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act(async () => {
                    const result = await api<{ mcp_config: object }>(
                      "/agents/grants",
                      { name, scopes, days },
                    );
                    setConfig(result.mcp_config);
                    setName("");
                    await refresh();
                  });
                }}
              >
                <label>
                  {t("Nombre de la IA", "AI name")}
                  <input className="h-campo"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("Ej. Codex personal", "E.g. Personal Codex")}
                  />
                </label>
                <fieldset className="agent-scopes">
                  <legend>{t("Permisos", "Permissions")}</legend>
                  {scopeCopy.map(([id, es, en, descEs, descEn]) => (
                    <label key={id}>
                      <input className="h-cas"
                        type="checkbox"
                        checked={scopes.includes(id)}
                        onChange={(e) =>
                          setScopes(
                            e.target.checked
                              ? [...scopes, id]
                              : scopes.filter((s) => s !== id),
                          )
                        }
                      />
                      <span>
                        <strong>{t(es, en)}</strong>
                        <small>{t(descEs, descEn)}</small>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <label>
                  {t("Caduca en", "Expires in")}
                  <select className="h-sel"
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                  >
                    <option value={7}>{t("7 días", "7 days")}</option>
                    <option value={30}>{t("30 días", "30 days")}</option>
                    <option value={90}>{t("90 días", "90 days")}</option>
                  </select>
                </label>
                <button
                  className="h-btn h-btn-1"
                  disabled={
                    busy ||
                    !name.trim() ||
                    scopes.length === 0 ||
                    config !== null
                  }
                >
                  <KeyRound size={17} />
                  {t("Crear conexión", "Create connection")}
                </button>
              </form>
              {config && (
                <div className="agent-credential" role="status">
                  <h3>
                    {t(
                      "Tu conexión está preparada",
                      "Your connection is ready",
                    )}
                  </h3>
                  <p>
                    {t(
                      "Contiene una clave y solo se muestra ahora.",
                      "It contains a key and is only shown now.",
                    )}
                  </p>
                  <button
                    className="h-btn"
                    onClick={() => saveFile(config, "Dorian-MCP.json")}
                  >
                    <Download size={16} />
                    {t(
                      "Descargar configuración MCP",
                      "Download MCP configuration",
                    )}
                  </button>
                  <button
                    className="h-btn h-btn-0"
                    onClick={() => setConfig(null)}
                  >
                    {t("Ya la he guardado", "I have saved it")}
                  </button>
                  {!hub.enabled && (
                    <p>
                      {t(
                        "Las conexiones están en pausa.",
                        "Connections are paused.",
                      )}
                    </p>
                  )}
                </div>
              )}
              <div className="agent-grants">
                <h3>{t("Conexiones creadas", "Created connections")}</h3>
                {hub.grants.length === 0 ? (
                  <p className="muted">
                    {t(
                      "Ninguna IA tiene acceso todavía.",
                      "No AI has access yet.",
                    )}
                  </p>
                ) : (
                  hub.grants.map((g) => (
                    <div className="agent-grant" key={g.id}>
                      <strong>{g.name}</strong>
                      <small>
                        {g.revoked
                          ? t("Revocada", "Revoked")
                          : g.expired
                            ? t("Caducada", "Expired")
                            : t("Caduca el ", "Expires ") +
                              new Date(g.expires_at).toLocaleDateString(
                                t("es-ES", "en-GB"),
                              )}
                      </small>
                      <p>
                        {g.scopes
                          .map((s) => {
                            const copy = scopeCopy.find((c) => c[0] === s);
                            return copy ? t(copy[1], copy[2]) : s;
                          })
                          .join(", ")}
                      </p>
                      {!g.revoked && (
                        <button
                          className="h-btn h-btn-0 h-btn-x"
                          disabled={busy}
                          onClick={() =>
                            change(() =>
                              api(
                                "/agents/grants/" + g.id,
                                undefined,
                                "DELETE",
                              ),
                            )
                          }
                        >
                          {t("Revocar acceso", "Revoke access")}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
              <p className="muted agent-footnote">
                {t(
                  "Revocar corta las consultas nuevas; lo ya recibido por un proveedor no se borra.",
                  "Revoking stops new queries; what a provider already received is not erased.",
                )}
              </p>
      {personal && knowledge && (
        <label className="agent-knowledge">
          {t("Búsqueda de recuerdos y contexto", "Memory and context search")}
          <select className="h-sel" value={knowledge} disabled={busy} onChange={(event) => {
            const value = event.target.value;
            act(async () => {
              await api("/settings", { "knowledge.backend": value }, "PATCH");
              setKnowledge(value);
            });
          }}>
            <option value="local">{t("Solo local", "Local only")}</option>
            <option value="shadow">{t("Comparar con Mopple", "Compare with Mopple")}</option>
            <option value="mopple">{t("Buscar con Mopple", "Search with Mopple")}</option>
          </select>
          <small>{t("La consulta se envía a Mopple.", "The query is sent to Mopple.")}</small>
        </label>
      )}
      <FamilySources api={api} />
            </aside>
          </div>
        </>
      )}
    </div>
    </Frame>
  );
}
