import { useEffect, useRef, useState } from "react";
import { API, useText } from "./shared";

type FileMatch = { uri: string; title: string };
type FilePage = { files: FileMatch[]; next_offset: number | null };
type FileRef = { uri: string; revision: string };

export function ComparisonFiles({ api, project, value, choose }: {
  api: API; project: string; value: string; choose: (ref: FileRef) => void;
}) {
  const t = useText();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<FilePage>();
  const [searched, setSearched] = useState("");
  const [picked, setPicked] = useState<FileMatch>();
  const [busy, setBusy] = useState<"search" | "select">();
  const [error, setError] = useState<"search" | "select">();
  const picker = useRef<HTMLDetailsElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function search(more = false) {
    setBusy("search");
    setError(undefined);
    try {
      const next = await api<FilePage>("/reflection/comparison-files", {
        project_uri: project, query, offset: more ? page?.next_offset ?? 0 : 0,
      });
      setPage({ ...next, files: more ? [...(page?.files ?? []), ...next.files] : next.files });
      setSearched(query);
    } catch {
      setError("search");
    } finally {
      setBusy(undefined);
    }
  }

  async function select(file: FileMatch) {
    setBusy("select");
    setError(undefined);
    try {
      const ref = await api<FileRef>("/reflection/comparison-file", { uri: file.uri });
      if (mounted.current) {
        choose(ref);
        setPicked(file);
        if (picker.current) {
          picker.current.open = false;
          picker.current.querySelector("summary")?.focus();
        }
      }
    } catch {
      setError("select");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="comparison-file-picker">
      {picked?.uri === value && <p role="status">{t("Archivo de Atlas", "Atlas file")}: {picked.title}</p>}
      <details ref={picker}>
        <summary>{t("Buscar archivo en Atlas", "Find a file in Atlas")}</summary>
        <div className="family-source-search">
          <label>{t("Nombre del archivo", "File name")}
            <input className="h-campo" type="search" value={query} disabled={!!busy} onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && !busy) {
                  event.preventDefault();
                  void search();
                }
              }} />
          </label>
          <button type="button" className="h-btn" disabled={!!busy} onClick={() => void search()}>
            {t("Buscar", "Search")}
          </button>
        </div>
        {busy && <p role="status">{busy === "search" ? t("Buscando archivos…", "Searching files…")
          : t("Leyendo la revisión…", "Reading the revision…")}</p>}
        {error && <p role="alert">{error === "search" ? t("No se pudieron buscar archivos en Atlas.", "Could not search files in Atlas.")
          : t("No se pudo recuperar la revisión. Prueba otro archivo o introduce la referencia.", "Could not get the revision. Try another file or enter the reference.")}</p>}
        {page && !page.files.length && !busy && !error && <p role="status">
          {t("No hay archivos para esta búsqueda.", "No files match this search.")}
        </p>}
        {!!page?.files.length && (
          <ul className="family-source-results">
            {page.files.map((file) => <li key={file.uri}>
              <button type="button" className="h-btn h-btn-0" disabled={!!busy} onClick={() => void select(file)}>{file.title}</button>
            </li>)}
          </ul>
        )}
        {page?.next_offset != null && searched === query && <button type="button" className="h-btn h-btn-0"
          disabled={!!busy} onClick={() => void search(true)}>{t("Ver más archivos", "Show more files")}</button>}
      </details>
    </div>
  );
}
