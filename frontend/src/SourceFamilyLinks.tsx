import { useEffect, useState } from "react";
import { openFamilyItem } from "./Family";
import { API, useText } from "./shared";

type Link = { uri: string; title: string };

export function SourceFamilyLinks({ api, sourceId }: { api: API; sourceId: string }) {
  const t = useText();
  const path = "/sources/" + encodeURIComponent(sourceId) + "/family-links";
  const [links, setLinks] = useState<Link[]>([]);
  const [uri, setUri] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(operation: () => Promise<void>, failure: string) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError((reason as Error).message === "family_link_address"
        ? t("Pega una dirección de familia que empiece por hoard://.", "Paste a family address starting with hoard://.")
        : failure);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run(async () => setLinks(await api<Link[]>(path)), t("No se han podido cargar los vínculos.", "Could not load the links."));
  }, [path]);

  function save() {
    return run(async () => {
      setLinks(await api<Link[]>(path, { uri, title }, "PUT"));
      setUri("");
      setTitle("");
    }, t("No se ha podido guardar el vínculo.", "Could not save the link."));
  }

  return (
    <div className="source-family-links">
      <form className="family-source-search" onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}>
        <label>
          {t("Dirección del vínculo", "Link address")}
          <input className="h-campo" value={uri} onChange={(event) => setUri(event.target.value)} />
        </label>
        <label>
          {t("Nombre del vínculo (opcional)", "Link name (optional)")}
          <input className="h-campo" value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <button type="submit" className="h-btn" disabled={busy || !uri.trim()}>
          {t("Añadir vínculo", "Add link")}
        </button>
      </form>
      {busy && <p role="status">{t("En curso…", "Working…")}</p>}
      {error && <p role="alert">{error}</p>}
      {!!links.length && (
        <ul className="family-source-results">
          {links.map((link) => (
            <li className="family-source-actions" key={link.uri}>
              <button type="button" className="h-btn h-btn-0" disabled={busy} onClick={() =>
                run(async () => { await openFamilyItem(api, link.uri); }, t("No se ha podido abrir el vínculo.", "Could not open the link."))
              }>
                {link.title || link.uri}
              </button>
              <button type="button" className="h-btn h-btn-0" disabled={busy} onClick={() =>
                run(async () => setLinks(await api<Link[]>(path, { uri: link.uri }, "DELETE")),
                  t("No se ha podido quitar el vínculo.", "Could not remove the link."))
              }>
                {t("Quitar vínculo", "Remove link")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
