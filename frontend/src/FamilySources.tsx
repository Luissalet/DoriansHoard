import { useEffect, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { refreshOpenViews } from "./copilot-context";
import { API, Source, useText } from "./shared";
import { familyUri } from "./open-uri";
import { openFamilyItem } from "./Family";
import { SourceFamilyLinks } from "./SourceFamilyLinks";
import "./family-sources.css";

type Reference = {
  uri: string;
  app: string;
  title: string;
  locator: string | null;
  snippet: string;
  original_uri?: string;
};
type Results = { items: Reference[]; error?: string; cached?: boolean; reason?: string };
export function FileFamilyItem({ api, id, kind }: { api: API; id: string; kind: "quote" | "highlight" | "card" }) {
  const t = useText();
  const highlight = kind === "highlight";
  const card = kind === "card";
  const [destination, setDestination] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function fileOrOpen() {
    setPending(true);
    setMessage("");
    try {
      if (destination) {
        await openFamilyItem(api, destination);
      } else {
        const action = highlight ? "family-highlight" : "family-copy";
        const collection = card ? "/reflection/cards/" : "/claims/";
        const result = await api<{ ok: boolean; uri?: string; reason?: string }>(
          collection + encodeURIComponent(id) + "/" + action, {},
        );
        if (result.reason === "demo") {
          setMessage(card
            ? t("Abre el archivo personal para archivar la ficha.", "Open the personal archive to file the card.")
            : t("Abre el archivo personal para enviar la cita.", "Open the personal archive to send the quote."));
          return;
        }
        if (!result.ok || !result.uri) throw Error("not_filed");
        setDestination(result.uri);
        setMessage(highlight
          ? t("Subrayado guardado.", "Highlight saved.")
          : card ? t("Ficha archivada.", "Card filed.") : t("Cita archivada.", "Quote filed."));
      }
    } catch {
      if (destination) {
        setMessage(t("No se ha podido abrir el elemento.", "Could not open the item."));
      } else {
        setMessage(highlight
          ? t("No se ha podido subrayar la cita en el original.", "Could not highlight the quote in the original.")
          : card ? t("No se ha podido archivar la ficha. Vuelve a intentarlo.", "Could not file the card. Try again.")
            : t("No se ha podido archivar la cita. Vuelve a intentarlo.", "Could not file the quote. Try again."));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="family-source-actions">
      <button type="button" className="secondary small" disabled={pending} onClick={fileOrOpen}>
        {pending ? t("En curso…", "Working…") : highlight
          ? destination ? t("Abrir subrayado en Links", "Open highlight in Links") : t("Subrayar en Links", "Highlight in Links")
          : destination ? t("Abrir documento en Kafka", "Open document in Kafka")
            : card ? t("Archivar ficha en Kafka", "File card in Kafka") : t("Archivar cita en Kafka", "File quote in Kafka")}
      </button>
      {message && <span role="status">{message}</span>}
    </div>
  );
}

export function PublishSourceReference({ api, source }: { api: API; source: Source }) {
  const t = useText();
  const path = "/sources/" + encodeURIComponent(source.id) + "/family-reference";
  const [state, setState] = useState<{ available: boolean; published: boolean }>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    api<{ available: boolean; published: boolean }>(path)
      .then((value) => { if (active) setState(value); })
      .catch(() => { if (active) setMessage(t("No se ha podido consultar la referencia.", "Could not check the reference.")); });
    return () => { active = false; };
  }, [path]);

  if (!state?.available) return message ? <p role="status">{message}</p> : null;

  async function setPublished(published: boolean) {
    setPending(true);
    setMessage("");
    try {
      const result = await api<{ ok: boolean; queued?: boolean }>(path, published ? {} : undefined, published ? "POST" : "DELETE");
      if (!result.ok && !result.queued) throw Error("publication_failed");
      setState({ available: true, published });
      setMessage(result.queued
        ? t("Cambio en cola para la memoria central.", "Change queued for central memory.")
        : published
          ? t("Referencia publicada.", "Reference published.")
          : t("Referencia retirada.", "Reference withdrawn."));
    } catch {
      setMessage(t("La memoria central no ha podido guardar el cambio.", "Central memory could not save the change."));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="family-source-actions">
      <button type="button" className="secondary small" disabled={pending} onClick={() => setPublished(!state.published)}>
        {state.published ? t("Retirar referencia de la memoria", "Withdraw reference from memory")
          : t("Publicar referencia en la memoria", "Publish reference to memory")}
      </button>
      {(pending || message) && <span role="status">{pending ? t("En curso…", "Working…") : message}</span>}
    </div>
  );
}

export function SourceFollowUps({ api, source }: { api: API; source: Source }) {
  const personOrigin = ["attributed", "assistant"].includes(source.kind)
    && /^hoard:\/\/people\/person\/[^\s#]+(?:#[^\s]+)?$/.test(source.text.trimEnd().split(/\r?\n/).at(-1)?.trim() ?? "");
  return (
    <>
      {personOrigin && <ReviewDeadline api={api} source={source} people />}
      <ReviewDeadline api={api} source={source} />
    </>
  );
}

function ReviewDeadline({ api, source, people = false }: { api: API; source: Source; people?: boolean }) {
  const t = useText();
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; uri?: string; reason?: string }>();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState(false);
  const resultUri = result?.ok ? result.uri : undefined;

  async function save() {
    setSaving(true);
    setResult(undefined);
    setOpenError(false);
    try {
      setResult(await api("/sources/" + encodeURIComponent(source.id) + "/review-deadline", {
        day,
        title: people ? note : t("Revisar una fuente de Dorian", "Review a Dorian source"),
        destination: people ? "people" : "kafka",
      }));
    } catch {
      setResult({ ok: false });
    } finally {
      setSaving(false);
    }
  }

  async function openFollowUp(uri: string) {
    setOpenError(false);
    setOpening(true);
    try {
      await openFamilyItem(api, uri);
    } catch {
      setOpenError(true);
    } finally {
      setOpening(false);
    }
  }

  return (
    <details className="family-sources">
      <summary>{people ? t("Crear recordatorio en People", "Create reminder in People")
        : t("Programar una revisión", "Schedule a review")}</summary>
      <form className="family-source-search" onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}>
        <label>
          {people ? t("Fecha del recordatorio", "Reminder date") : t("Fecha de revisión", "Review date")}
          <input type="date" value={day} disabled={saving} onChange={(event) => {
            setDay(event.target.value);
            if (people) setResult(undefined);
          }} required />
        </label>
        {people && (
          <label>
            {t("Texto del recordatorio", "Reminder text")}
            <input value={note} disabled={saving} maxLength={1998 - familyUri("source", source.id).length} onChange={(event) => {
              setNote(event.target.value);
              setResult(undefined);
            }} required />
          </label>
        )}
        <button type="submit" className="secondary"
          disabled={saving || !day || (people && (!note.trim() || Boolean(resultUri)))}>
          {saving ? t("Guardando…", "Saving…") : people
            ? t("Guardar recordatorio", "Save reminder")
            : t("Guardar plazo en Kafka", "Save deadline in Kafka")}
        </button>
      </form>
      {resultUri && (
        <div className="family-source-actions">
          <span role="status">{people ? t("Recordatorio guardado.", "Reminder saved.")
            : t("Plazo guardado.", "Deadline saved.")}</span>
          <button type="button" className="text-button" disabled={opening} onClick={() => openFollowUp(resultUri)}>
            {opening ? t("Abriendo…", "Opening…") : people
              ? t("Abrir recordatorio en People", "Open reminder in People")
              : t("Abrir plazo en Kafka", "Open deadline in Kafka")}
          </button>
        </div>
      )}
      {resultUri && openError && <p role="alert">{people
        ? t("No se ha podido abrir el recordatorio.", "Could not open the reminder.")
        : t("No se ha podido abrir el plazo.", "Could not open the deadline.")}</p>}
      {result && !result.ok && <p role="alert">{result.reason === "demo"
        ? t("Abre el archivo personal para guardar el seguimiento.", "Open the personal archive to save the follow-up.")
        : people ? t("No se ha podido guardar el recordatorio en People. Vuelve a intentarlo.", "Could not save the reminder in People. Try again.")
          : t("No se ha podido guardar el plazo en Kafka. Vuelve a intentarlo.", "Could not save the deadline in Kafka. Try again.")}</p>}
    </details>
  );
}

export function RelatedSources({ api, sourceId }: { api: API; sourceId: string }) {
  const t = useText();
  const [results, setResults] = useState<Results | null>(null);
  const [searching, setSearching] = useState(false);
  const [opened, setOpened] = useState(false);

  async function load() {
    setSearching(true);
    setResults(null);
    try {
      const uri = familyUri("source", sourceId);
      setResults(await api<Results>("/family/related?uri=" + encodeURIComponent(uri)));
    } catch {
      setResults({ items: [], error: "failed" });
    } finally {
      setSearching(false);
    }
  }

  const message = searching
    ? t("Buscando en las otras aplicaciones…", "Looking in the other apps…")
    : results?.reason === "declined"
      ? t("Elemento privado: no se consulta la memoria.", "Private item: the memory is not asked.")
      : results?.error
        ? t("La memoria central no ha podido contestar.", "Central memory could not answer.")
        : results?.items?.length === 0
          ? t("Nada relacionado en otras aplicaciones", "Nothing related in other apps")
          : "";

  return (
    <details className="family-sources" onToggle={(event) => {
      if (event.currentTarget.open && !opened) {
        setOpened(true);
        void load();
      }
    }}>
      <summary>{t("Relacionado en la familia", "Related across the family")}</summary>
      {opened && <SourceFamilyLinks api={api} sourceId={sourceId} />}
      {message && <p role="status">{message}</p>}
      {results?.error && (
        <button type="button" className="secondary small" onClick={load}>{t("Reintentar", "Retry")}</button>
      )}
      <SourceResults api={api} results={results} />
    </details>
  );
}

export function FamilySources({ api, onImported }: {
  api: API;
  onImported?: (source: Source & { partial: boolean }) => void;
}) {
  const t = useText();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [searching, setSearching] = useState(false);
  const [importing, setImporting] = useState<string>();
  const [importError, setImportError] = useState("");

  async function importOriginal(uri: string) {
    setImporting(uri);
    setImportError("");
    try {
      const source = await api<Source & { partial: boolean }>("/family-sources/import-original", { uri });
      await refreshOpenViews();
      onImported?.(source);
    } catch (error) {
      const messages: Record<string, [string, string]> = {
        family_document_unsupported: [
          "Pega la dirección de un enlace de Links, un documento de Kafka, un acta de Talos o una ficha de People.",
          "Paste a Links address, a Kafka document address, a Talos meeting address or a People profile address.",
        ],
        family_minutes_missing: ["El acta aún no está guardada en Talos.", "The meeting minutes are not saved in Talos yet."],
        family_page_address: ["Indica la página con #page: seguido de su número.", "Use #page: followed by the page number."],
        family_document_empty: ["El original todavía no tiene texto disponible.", "The original has no text available yet."],
        family_document_demo: ["Abre el archivo personal para importar el original.", "Open the personal archive to import the original."],
      };
      setImportError(t(...(messages[(error as Error).message] ?? [
        "No se ha podido leer el original. Vuelve a intentarlo.", "Could not read the original. Try again.",
      ])));
    } finally {
      setImporting(undefined);
    }
  }

  async function search() {
    setSearching(true);
    setResults(null);
    try {
      setResults(await api<Results>("/family-sources/search", { query: query.trim() }));
    } catch {
      setResults({ items: [], error: "failed" });
    } finally {
      setSearching(false);
    }
  }

  const state = searching
    ? t("Buscando en la memoria central…", "Searching central memory…")
    : results?.error === "demo"
      ? t("Abre el archivo personal para consultar la memoria central.", "Open the personal archive to search central memory.")
      : results?.error === "unavailable"
        ? t("La memoria central no está disponible.", "Central memory is unavailable.")
        : results?.error
          ? t("La memoria central no ha podido contestar.", "Central memory could not answer.")
          : results?.items.length === 0
            ? t("No se han encontrado fuentes.", "No sources found.")
            : "";

  return (
    <details className="family-sources">
      <summary>{t("Buscar fuentes en la familia", "Find sources across the family")}</summary>
      <form className="family-source-search" onSubmit={(event) => {
        event.preventDefault();
        void search();
      }}>
        <label>
          {t("Palabras o dirección de familia", "Words or family address")}
          <input value={query} onChange={(event) => {
            setQuery(event.target.value);
            setImportError("");
          }} />
        </label>
        <button type="submit" className="primary" disabled={searching || Boolean(importing) || !query.trim()}>
          <Search size={16} />
          {results?.error && results.error !== "demo" ? t("Reintentar", "Retry") : t("Buscar", "Search")}
        </button>
        {onImported && /^hoard:\/\//i.test(query.trim()) && (
          <button type="button" className="secondary" disabled={searching || Boolean(importing)}
            onClick={() => importOriginal(query.trim())}>
            {importing === query.trim() ? t("Importando el original…", "Importing original…") : t("Importar original", "Import original")}
          </button>
        )}
      </form>
      {state && <p role="status">{state}</p>}
      {importError && <p role="alert">{importError}</p>}
      <SourceResults api={api} results={results} onImport={onImported && importOriginal} importing={importing} />
    </details>
  );
}

type OriginalImport = {
  onImport?: (uri: string) => Promise<void>;
  importing?: string;
};

function SourceResults({ api, results, onImport, importing }: { api: API; results: Results | null } & OriginalImport) {
  const t = useText();
  if (!results?.items?.length) return null;
  return (
    <>
      {results.cached && <p role="status">{t("Resultados de la última consulta.", "Results from the last search.")}</p>}
      <ul className="family-source-results">
        {results.items.map((item) => <li key={item.uri}>
          <FamilySource api={api} item={item} onImport={onImport} importing={importing} />
        </li>)}
      </ul>
    </>
  );
}

function FamilySource({ api, item, onImport, importing }: { api: API; item: Reference } & OriginalImport) {
  const t = useText();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [sourceId, setSourceId] = useState<string>();
  const originalUri = item.original_uri;
  const reference = { uri: item.uri, title: item.title, locator: item.locator, snippet: item.snippet };

  async function run(operation: () => Promise<void>, error: string) {
    setPending(true);
    setMessage("");
    try {
      await operation();
    } catch {
      setMessage(error);
    } finally {
      setPending(false);
    }
  }

  const open = () => run(async () => {
    const result = await openFamilyItem(api, item.uri, item.locator);
    if (!result.opened) return;
    setMessage(result.exact
      ? t("Abierto en su aplicación.", "Opened in its app.")
      : t("Abierto en la portada de su aplicación.", "Opened on its app’s home page."));
  }, t("No se ha podido abrir el original.", "Could not open the original."));

  const save = () => run(async () => {
    const source = await api<Source>("/family-sources", reference);
    await refreshOpenViews();
    setSourceId(source.id);
  }, t("No se ha podido guardar la fuente.", "Could not save the source."));

  return (
    <article>
      <span className="muted">{item.app}</span>
      <h3>{item.title || t("Fuente de la familia", "Family source")}</h3>
      {item.snippet && <p>{item.snippet}</p>}
      <div className="family-source-actions">
        {onImport && originalUri && (
          <button type="button" className="secondary small" disabled={pending || Boolean(importing)}
            onClick={() => onImport(originalUri)}>
            {importing === originalUri ? t("Importando el original…", "Importing original…") : t("Importar original", "Import original")}
          </button>
        )}
        <button type="button" className="secondary small" onClick={open} disabled={pending}>
          <ExternalLink size={15} />{t("Abrir original", "Open original")}
        </button>
        {sourceId ? (
          <a className="text-button" href={`#/source/${encodeURIComponent(sourceId)}`}>
            {t("Abrir fuente guardada", "Open saved source")}
          </a>
        ) : (
          <button type="button" className="secondary small" onClick={save} disabled={pending}>
            {t("Guardar en el archivo", "Save to archive")}
          </button>
        )}
      </div>
      {(pending || message) && <p role="status">{pending ? t("En curso…", "Working…") : message}</p>}
    </article>
  );
}
