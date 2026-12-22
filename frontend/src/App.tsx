import { useCallback, useState, useEffect, useMemo, useRef } from "react";
import {
  Archive as ArchiveIcon,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BrainCircuit,
  Cable,
  Check,
  ContactRound,
  Cpu,
  Download,
  Files,
  FlaskConical,
  GitCompare,
  MessageCircle,
  NotebookPen,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import {
  Locale,
  useText,
  Language,
  Archive,
  Claim,
  Source,
  API,
  Status,
  authorName,
  kindLabels,
  errors,
} from "./shared";
import { Lab } from "./Lab";
import { Neuro } from "./Neuro";
import { Agents } from "./Agents";
import { Reflection, type ReflectionSection } from "./Reflection";
import { Frame, type NavGroup, type NavItem, Notices, type PaletteItem, Shell, toggleTheme, usePalette } from "./Shell";
import { PersonaSheet, usePersonaPermissionWrites } from "./PersonaSheet";
import { editorSnapshot, onRefresh, setView } from "./copilot-context";
import { useEditorContext } from "./copilot-react";
import { comparisonHref, itemPages, linkedItem, LinkedItem } from "./open-uri";
import { CopyFamilyAddress, FamilyText, MissingFamilyItem, useFamilyArrival } from "./Family";
import { FamilySources, FileFamilyItem, PublishSourceReference, RelatedSources, SourceFollowUps } from "./FamilySources";

type Page =
  "reflection" | "persona" | "archive" | "sources" | "lab" | "neuro" | "privacy" | "agents";
export default function App() {
  const [lang, setLang] = useState<Language>(() =>
    localStorage.getItem("hoard_language") === "en" ? "en" : "es",
  );
  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem("hoard_language", lang);
  }, [lang]);
  return (
    <Locale.Provider value={lang}>
      <Workspace lang={lang} setLang={setLang} />
    </Locale.Provider>
  );
}

const wide = () => window.innerWidth > 760;
const foldSourceText = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

function Workspace({
  lang,
  setLang,
}: {
  lang: Language;
  setLang: (l: Language) => void;
}) {
  const t = useText(),
    [page, setPage] = useState<Page>("reflection"),
    [section, setSection] = useState<ReflectionSection>("conversation"),
    [menu, setMenu] = useState(false),
    [space, setSpace] = useState("personal");
  const [archive, setArchive] = useState<Archive>({
      sources: [],
      claims: [],
      events: [],
    }),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string | null>(null),
    [sourceId, setSourceId] = useState<string | null>(null),
    [sourceQuery, setSourceQuery] = useState(""),
    [adding, setAdding] = useState(false),
    [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [result, setResult] = useState<{ status: string; matches: Claim[] } | null>(
      null,
    );
  const detailRef = useRef<HTMLElement>(null);
  const emptyPendingRef = useRef<HTMLHeadingElement>(null);
  const sourceSearchRef = useRef<HTMLInputElement>(null);
  const [linked, setLinkedState] = useState<LinkedItem | null>(null);
  const setLinked = (item: LinkedItem | null) => {
    if (item?.kind === "comparison" || linkedItem(window.location.hash)?.kind === "comparison") {
      const hash = item?.kind === "comparison" ? comparisonHref(item.id, item.caseKey, item.previousRequestId) : "";
      if (hash !== window.location.hash) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search + hash);
      }
    }
    setLinkedState(item);
  };
  const [reviewing, setReviewing] = useState(false);
  const api = useCallback<API>(async (path, data, method) => {
    let response: Response;
    try {
      response = await fetch("/api" + path, {
        method: method ?? (data === undefined ? "GET" : "POST"),
        headers: {
          "Content-Type": "application/json",
          "X-Hoard-Request": "1",
          "X-Hoard-Space": space,
        },
        ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
      });
    } catch {
      throw Error("network");
    }
    if (response.status === 401) {
      await fetch("/api/session");
      throw Error("network");
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw Error(
        body.error ?? (response.status === 422 ? "invalid_archive" : "network"),
      );
    }
    return response.json();
  }, [space]);
  const personaWrites = usePersonaPermissionWrites(api, space);
  const refresh = async () => {
    const updated = await api<Archive>("/archive");
    setArchive(updated);
    setResult(null);
    return updated;
  };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "network");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let live = true;
    setReady(false);
    setLinkedState(null);
    setReviewing(false);
    setSelected(null);
    setSourceId(null);
    setSourceQuery("");
    setResult(null);
    setQuery("");
    setAdding(false);
    setNotice("");
    setError("");
    (async () => {
      try {
        await fetch("/api/session");
        if (space === "demo") await api("/demo", {});
        const data = await api<Archive>("/archive");
        if (live) {
          setArchive(data);
          setReady(true);
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [space]);
  // What the shared assistant panel may ask about: which page, claim and source are open (the app has no URL routes).
  useEffect(() => {
    setView({ space, page, claimId: selected, sourceId });
  }, [space, page, selected, sourceId]);
  // When the assistant finishes a turn, reload the archive in place (the search result and open forms stay as they are).
  useEffect(() => {
    let live = true;
    const unsubscribe = onRefresh(async () => {
      if (!ready) return;
      const data = await api<Archive>("/archive");
      if (live) setArchive(data);
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, [api, ready]);
  const navigate = (p: Page, part: ReflectionSection = "conversation") => {
    setLinked(null);
    setReviewing(false);
    setPage(p);
    setSection(part);
    setMenu(false);
    setAdding(false);
    // With room for both, a list opens with its first row beside it.
    setSelected(p === "archive" && wide() ? (archive.claims[0]?.id ?? null) : null);
    setSourceId(p === "sources" && wide() ? (archive.sources[0]?.id ?? null) : null);
    setNotice("");
  };
  const addSource = () => {
    navigate("sources");
    setAdding(true);
  };
  const switchSpace = () => {
    setReady(false);
    setLinked(null);
    setSpace(space === "personal" ? "demo" : "personal");
  };
  const openSource = (id: string) => {
    setLinked({ kind: "source", id, local: true });
    setSourceId(id);
    setSelected(null);
  };
  const openReflectionCard = (id: string, fromTurnId?: string, compareFromTurn?: boolean) => {
    navigate("reflection");
    setLinked({ kind: "card", id, local: true, fromTurnId, compareFromTurn });
  };
  const archiveRef = useRef(archive);
  archiveRef.current = archive;
  useEffect(() => {
    if (!ready) return;
    const openLinked = () => {
      const target = linkedItem(window.location.hash);
      if (!target) {
        if (!window.location.hash) setLinkedState((current) => current?.kind === "comparison" ? null : current);
        return;
      }
      if (target.kind !== "comparison") {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      const event = target.kind === "review"
        ? archiveRef.current.events.find((entry) => entry.id === target.id)
        : undefined;
      setPage(itemPages[target.kind]);
      setMenu(false);
      setLinked(target);
      setReviewing(false);
      setAdding(false);
      setFilter("all");
      setQuery("");
      setResult(null);
      setNotice("");
      setError("");
      setSourceId(target.kind === "source" ? target.id : null);
      setSelected(target.kind === "claim" ? target.id : (event?.claim_id ?? null));
    };
    openLinked();
    window.addEventListener("hashchange", openLinked);
    return () => window.removeEventListener("hashchange", openLinked);
  }, [ready]);
  const claim = archive.claims.find((c) => c.id === selected);
  const source = archive.sources.find((s) => s.id === (sourceId ?? claim?.source_id));
  const sourceResults = useMemo(() => {
    const term = foldSourceText(sourceQuery.trim());
    if (page !== "sources" || !term) return archive.sources;
    return archive.sources.filter((entry) =>
      foldSourceText(entry.title + "\n" + entry.author + "\n" + entry.text).includes(term),
    );
  }, [page, sourceQuery, archive.sources]);
  const ownerArchiveTarget = linked && ["claim", "source", "review", "subject"].includes(linked.kind);
  const review = linked?.kind === "review" && archive.events.find((event) => event.id === linked.id);
  const otherSubject = linked?.kind === "subject" && linked.id === "other"
    && archive.claims.some((entry) => entry.subject === "other");
  const missing = ownerArchiveTarget && (
    linked.kind === "source" ? !source : linked.kind === "subject" ? !otherSubject
    : !claim || !source || (linked.kind === "review" && !review)
  );
  const arrival = useFamilyArrival(
    ownerArchiveTarget && !missing ? linked : null,
    linked?.kind === "source" ? "source-detail" : review ? "review-" + review.id
      : otherSubject ? "archive-subject" : "evidence-panel",
    linked?.kind === "source" ? (source?.title ?? "") : review ? t("Revisión", "Review")
      : otherSubject ? t("Atribuido a otras personas", "Attributed to others") : (claim?.text.slice(0, 100) ?? ""),
  );
  const confirmed = archive.claims.filter(
    (c) =>
      c.state === "confirmed" &&
      c.kind === "owner_statement" &&
      c.subject === "owner",
  ).length;
  const pending = archive.claims.filter((c) => c.state === "proposed").length;
  const interpretations = archive.claims.filter(
    (c) => c.kind === "inference",
  ).length;
  const list = result
    ? result.matches
    : archive.claims.filter(
        (c) =>
          (!otherSubject || c.subject === "other") && (filter === "all" ||
          (filter === "inference"
            ? c.kind === "inference"
            : c.state === filter)),
      );
  const reflectionItem = (id: ReflectionSection, Icon: NavItem["Icon"], label: string): NavItem => ({
    id, Icon, label, here: page === "reflection" && section === id, disabled: busy, open: () => navigate("reflection", id),
  });
  const pageItem = (id: Page, Icon: NavItem["Icon"], label: string, count?: number, quiet?: boolean): NavItem => ({
    id, Icon, label, count, quiet, here: page === id, open: () => navigate(id),
  });
  const groups: NavGroup[] = [
    { title: t("El reflejo", "The reflection"), label: t("Secciones del reflejo", "Reflection sections"), items: [
      reflectionItem("conversation", MessageCircle, t("Conversar", "Talk")),
      reflectionItem("portrait", UserRound, t("Retrato", "Portrait")),
      reflectionItem("memories", NotebookPen, t("Recuerdos y expresión", "Memories and expression")),
      reflectionItem("comparisons", GitCompare, t("Comparaciones", "Comparisons")),
      reflectionItem("model", Cpu, t("Modelo", "Model")),
    ] },
    { title: t("Archivo", "Archive"), items: [
      pageItem("archive", ArchiveIcon, t("Mi archivo", "My archive"), pending),
      pageItem("sources", Files, t("Fuentes", "Sources"), archive.sources.length, true),
      pageItem("persona", ContactRound, t("Ficha de persona", "Persona sheet")),
    ] },
    { title: t("Estudio", "Study"), items: [
      pageItem("lab", FlaskConical, t("Laboratorio", "Laboratory")),
      pageItem("neuro", BrainCircuit, t("Neurociencia", "Neuroscience")),
    ] },
    { title: t("Acceso y copias", "Access and backups"), items: [
      pageItem("agents", Cable, t("Conexiones IA", "AI connections")),
      pageItem("privacy", ShieldCheck, t("Mis datos", "My data")),
    ] },
  ];
  const everywhere = groups.flatMap((group) => group.items);
  const here = everywhere.find((item) => item.here);
  const tabs: NavItem[] = [
    { ...groups[0].items[0], label: t("Reflejo", "Reflection"), here: page === "reflection" },
    { ...groups[1].items[0], label: t("Archivo", "Archive") },
    groups[1].items[1],
    groups[1].items[2],
  ].map((item, index) => index === 3 ? { ...item, label: t("Ficha", "Sheet") } : item);
  const scrollBehavior = (): ScrollBehavior =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
  const pick = (id: string) => {
    if (!otherSubject) setLinked(null);
    setSelected(id);
    setSourceId(null);
    setTimeout(() => {
      detailRef.current?.focus({ preventScroll: true });
    }, 20);
  };
  const reviewPending = (claims: Claim[], after: string | null = null) => {
    const index = claims.findIndex((entry) => entry.id === after);
    const next = claims.slice(index + 1).find((entry) => entry.state === "proposed")
      ?? claims.slice(0, Math.max(0, index)).find((entry) => entry.state === "proposed");
    if (next) {
      setReviewing(true);
      pick(next.id);
      return;
    }
    setReviewing(false);
    setSelected(null);
    requestAnimationFrame(() => emptyPendingRef.current?.focus());
  };
  const returnToClaim = () => {
    const id = selected;
    setLinked(null);
    setSelected(null);
    setReviewing(false);
    requestAnimationFrame(() => {
      const row = document.getElementById("claim-" + id);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
    });
  };
  const goTo = (hash: string) => {
    window.location.hash = hash;
  };
  const paletteItems: PaletteItem[] = [
    { id: "new-source", title: t("Nueva fuente", "New source"), keywords: "añadir nota texto add note text", run: addSource },
    ...everywhere.map((item) => ({ id: "page-" + item.id, title: item.label, keywords: "ir abrir go open", run: item.open })),
    { id: "theme", title: t("Claro u oscuro", "Light or dark"), keywords: "tema theme", run: toggleTheme },
    { id: "language", title: lang === "es" ? "English" : "Español", keywords: "idioma language", run: () => setLang(lang === "es" ? "en" : "es") },
    { id: "space", title: space === "personal" ? t("Explorar una demo", "Explore a demo") : t("Volver a mis datos", "Back to my data"),
      keywords: "ejemplo example demo", run: () => switchSpace() },
  ];
  usePalette(paletteItems);
  useArchiveSearch(archive, t("Mi archivo", "My archive"), goTo);
  const download = async (format: string) => {
    const response = await fetch("/api/export?format=" + format, {
      headers: { "X-Hoard-Space": space },
    });
    if (!response.ok) throw Error("network");
    const url = URL.createObjectURL(await response.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "Dorian-" + space + "." + format;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const detailBack = page === "archive" && selected ? () => setSelected(null)
    : page === "sources" && sourceId && !adding ? () => setSourceId(null) : undefined;
  const notices = (
    <>
      {arrival}
      {missing && <MissingFamilyItem back={() => navigate(page)} />}
      {space === "demo" && (
        <div className="h-aviso d-plain">
          <span className="h-crece">{t("Espacio de demostración. Datos inventados, aparte de tu archivo.", "Demo space. Invented data, separate from your archive.")}</span>
          <button type="button" className="h-btn h-btn-0 h-btn-s" onClick={switchSpace}>{t("Volver a mis datos", "Back to my data")}</button>
        </div>
      )}
      {error && (
        <div className="h-aviso d-error" role="alert">
          <span className="h-crece">
            {t(
                  ...(errors[error] ?? [
                    t(
                      "No se pudo completar la operación",
                      "Could not complete the operation",
                    ) +
                      ": " +
                      error,
                    t(
                      "No se pudo completar la operación",
                      "Could not complete the operation",
                    ) +
                      ": " +
                      error,
                  ]),
                )}
          </span>
          <button type="button" className="h-btn h-btn-0 h-btn-i" aria-label={t("Cerrar aviso", "Dismiss message")} onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {notice && <div className="h-aviso d-plain" role="status"><span className="h-crece">{notice}</span></div>}
    </>
  );
  return (
    <Shell
      title={here?.label ?? "Dorian"} groups={groups} tabs={tabs} menu={menu} setMenu={setMenu} back={detailBack}
      lang={lang} setLang={setLang} add={addSource}
      space={
        <button type="button" className="h-fila" disabled={busy} onClick={switchSpace}>
          <FlaskConical size={16} strokeWidth={1.5} aria-hidden="true" />
          <span className="h-crece">{space === "personal" ? t("Explorar una demo", "Explore a demo") : t("Volver a mis datos", "Back to my data")}</span>
        </button>
      }
      status={
        <>
          <span>{archive.sources.length} {archive.sources.length === 1 ? t("fuente", "source") : t("fuentes", "sources")}</span>
          <span>{confirmed} {confirmed === 1 ? t("declaración confirmada", "confirmed statement") : t("declaraciones confirmadas", "confirmed statements")}</span>
          <span>{pending} {t("por revisar", "to review")}</span>
          <span>{interpretations} {interpretations === 1 ? t("interpretación", "interpretation") : t("interpretaciones", "interpretations")}</span>
          <span className="h-crece" />
          {busy && <span role="status">{t("Trabajando…", "Working…")}</span>}
          <span>{space === "demo" ? t("Ejemplo sintético", "Synthetic example") : t("Archivo en este equipo", "Archive on this device")}</span>
        </>
      }
    >
      <Notices.Provider value={notices}>
        {!ready ? (
          <Frame title={t("Abriendo tu archivo", "Opening your archive")}>
            {error && <div className="h-vacio">
              <button type="button" className="h-btn" onClick={() => window.location.reload()}>{t("Reintentar", "Retry")}</button>
            </div>}
          </Frame>
        ) : (
          <>
            {page === "archive" && (
              <Frame
                title={t("Mi archivo", "My archive")}
                tools={
                  <>
                    <form className="d-find" role="search" onSubmit={(e) => {
                      e.preventDefault();
                      act(async () => {
                        setResult(await api("/search", { query }));
                        setSelected(null);
                        setReviewing(false);
                      });
                    }}>
                      <input
                        className="h-campo"
                        aria-label={t("Buscar evidencia", "Search evidence")}
                        title={t("Palabras exactas de declaraciones propias confirmadas y vigentes", "Exact words in current, confirmed own statements")}
                        placeholder={t("Palabras de tus declaraciones", "Words in your statements")}
                        value={query}
                        onChange={(e) => {
                          setQuery(e.target.value);
                          if (!e.target.value) setResult(null);
                        }}
                      />
                      <button className="h-btn" disabled={!query.trim() || busy}>{t("Consultar", "Search")}</button>
                    </form>
                    <div className="h-seg" role="group" aria-label={t("Estado", "Status")}>
                      {[
                        ["all", t("Todo", "All")],
                        ["confirmed", t("Confirmado", "Confirmed")],
                        ["proposed", t("Por revisar", "To review")],
                        ["inference", t("Interpretaciones", "Interpretations")],
                      ].map(([id, label]) => (
                        <button type="button" key={id} aria-pressed={!result && filter === id} onClick={() => {
                          setFilter(id);
                          setResult(null);
                          setReviewing(false);
                        }}>{label}</button>
                      ))}
                    </div>
                    <span className="d-count">{list.length}</span>
                  </>
                }
                detail={claim && source && (
                  <>
                    <div className="d-detail-bar">
                      <button type="button" className="h-btn h-btn-0 return-to-claim" onClick={returnToClaim}>
                        <ArrowLeft size={16} />{t("Volver a la afirmación", "Back to the claim")}
                      </button>
                      {reviewing && pending > 1 && (
                        <button type="button" className="h-btn h-btn-0" disabled={busy} onClick={() => reviewPending(archive.claims, claim.id)}>
                          {t("Siguiente pendiente", "Next pending claim")}<ArrowRight size={16} />
                        </button>
                      )}
                      <button type="button" className="h-btn h-btn-0 h-btn-i d-close" aria-label={t("Cerrar detalle", "Close details")} onClick={returnToClaim}>
                        <X size={16} />
                      </button>
                    </div>
                    <ClaimDetail
                          claim={claim}
                          reviewId={review ? review.id : undefined}
                          source={source}
                          archive={archive}
                          api={api}
                          busy={busy}
                          act={act}
                          refresh={async () => {
                            const updated = await refresh();
                            if (reviewing) reviewPending(updated.claims, claim.id);
                          }}
                          openReflectionCard={openReflectionCard}
                        />
                  </>
                )}
                detailId="evidence-panel" detailRef={detailRef} detailOpen={Boolean(claim)}
                detailLabel={t("Detalle de la memoria", "Memory details")}
              >
                {otherSubject && <h2 id="archive-subject" className="d-sub" tabIndex={-1}>{t("Atribuido a otras personas", "Attributed to others")}</h2>}
                {pending > 0 && !reviewing && (
                  <div className="h-aviso">
                    <span className="h-crece">{pending === 1 ? t("1 afirmación espera tu revisión", "1 claim awaits your review")
                      : t(`${pending} afirmaciones esperan tu revisión`, `${pending} claims await your review`)}</span>
                    <button type="button" className="h-btn h-btn-0 h-btn-s" onClick={() => {
                      setLinked(null);
                      setNotice("");
                      setResult(null);
                      setQuery("");
                      setFilter("proposed");
                      reviewPending(archive.claims);
                    }}>{t("Revisar pendientes", "Review pending claims")}</button>
                  </div>
                )}
                <section aria-label={t("Afirmaciones", "Claims")}>
                  {!list.length && filter === "proposed" && !result ? (
                    <div className="h-vacio">
                      <h2 tabIndex={-1} ref={emptyPendingRef}>{t("No quedan afirmaciones por revisar", "No claims left to review")}</h2>
                      <button type="button" className="h-btn" onClick={() => setFilter("all")}>{t("Ver todas", "View all claims")}</button>
                    </div>
                  ) : list.length === 0 ? (
                    <div className="h-vacio">
                      <h2>{result ? t("No tengo evidencia para esa búsqueda.", "I have no evidence for that search.")
                        : t("Todavía no hay afirmaciones", "There are no claims yet")}</h2>
                      {result && <p>{t("Busca palabras exactas de una declaración confirmada.", "Search for exact words from a confirmed statement.")}</p>}
                      <div className="button-row">
                        <button type="button" className="h-btn h-btn-1" onClick={addSource}>
                          <Plus size={16} />{t("Añadir una fuente", "Add a source")}
                        </button>
                        {!result && <button type="button" className="h-btn" onClick={switchSpace}>
                          {space === "personal" ? t("Ver un ejemplo", "See an example") : t("Volver al archivo personal", "Back to personal archive")}
                        </button>}
                      </div>
                    </div>
                  ) : list.map((c) => (
                    <button
                      type="button"
                      className="d-row d-claim memory-row"
                      id={"claim-" + c.id}
                      aria-pressed={selected === c.id}
                      aria-expanded={selected === c.id}
                      aria-controls={selected === c.id ? "evidence-panel" : undefined}
                      key={c.id}
                      onClick={() => pick(c.id)}
                    >
                      <b>{c.text}</b>
                      <span className="d-from">{archive.sources.find((s) => s.id === c.source_id)?.title}</span>
                      <span className="d-kind">{t(...kindLabels[c.kind])}</span>
                      <Status state={c.state} />
                    </button>
                  ))}
                </section>
              </Frame>
            )}
            {page === "sources" && adding && (
              <Frame title={t("Nueva fuente", "New source")}>
                <SourceForm
                      api={api}
                      busy={busy}
                      act={act}
                      cancel={() => setAdding(false)}
                      saved={async (id) => {
                        await refresh();
                        openSource(id);
                        setAdding(false);
                        setNotice(
                          t(
                            "Fuente guardada. Ahora puedes proponer una cita para revisarla.",
                            "Source saved. You can now propose a quote for review.",
                          ),
                        );
                      }}
                    />
              </Frame>
            )}
            {page === "sources" && !adding && (
              <Frame
                title={t("Fuentes", "Sources")}
                tools={
                  <>
                    {archive.sources.length > 0 && (
                      <input
                        ref={sourceSearchRef}
                        className="h-campo d-grow"
                        type="search"
                        aria-label={t("Buscar en tus fuentes", "Search your sources")}
                        placeholder={t("Título, autor o texto", "Title, author or text")}
                        value={sourceQuery}
                        onChange={(event) => setSourceQuery(event.target.value)}
                      />
                    )}
                    <span className="d-count">{sourceResults.length}</span>
                    <button type="button" className="h-btn h-btn-1 d-last" onClick={() => setAdding(true)}>
                      <Plus size={16} />{t("Añadir", "Add")}
                    </button>
                  </>
                }
                detail={source && (
                  <SourceDetail
                          key={source.id}
                          source={source}
                          archive={archive}
                          api={api}
                          busy={busy}
                          act={act}
                          refresh={refresh}
                          openReflectionCard={openReflectionCard}
                          backToSources={() => {
                            setLinked(null);
                            setSourceId(null);
                            requestAnimationFrame(() => sourceSearchRef.current?.focus());
                          }}
                          removed={(message) => {
                            navigate("sources");
                            if (message) setNotice(message);
                          }}
                        />
                )}
                detailOpen={Boolean(sourceId)}
                detailLabel={t("Fuente abierta", "Open source")}
              >
                <FamilySources api={api} onImported={(imported) => {
                          openSource(imported.id);
                          setNotice(imported.partial
                            ? t("Se ha guardado el texto que ofrece el original.", "Saved the text available from the original.")
                            : t("Fuente importada.", "Source imported."));
                        }} />
                {!archive.sources.length ? (
                  <div className="h-vacio">
                    <h2>{t("Todavía no hay fuentes", "There are no sources yet")}</h2>
                    <button type="button" className="h-btn" onClick={() => setAdding(true)}>
                      {t("Pegar una nota o importar un texto", "Paste a note or import a text")}
                    </button>
                  </div>
                ) : !sourceResults.length ? (
                  <p className="d-none" role="status">{t("No hay fuentes que coincidan.", "No sources match.")}</p>
                ) : (
                  sourceResults.map((s) => (
                    <button type="button" className="d-row d-source source-row" aria-pressed={sourceId === s.id} key={s.id} onClick={() => openSource(s.id)}>
                      <b>{s.title}</b>
                      <span className="d-from">{authorName(s.author, t)}</span>
                      <span className="d-kind">{t(...kindLabels[s.kind])}</span>
                      <time dateTime={s.created_at}>{shortDay(s.created_at, lang)}</time>
                    </button>
                  ))
                )}
              </Frame>
            )}
            {page === "lab" && <Lab key={space} api={api} busy={busy} act={act} target={linked} clearTarget={() => setLinked(null)} /> }
            {page === "reflection" && (
              <Reflection
                key={space}
                api={api}
                busy={busy}
                act={act}
                section={section}
                setSection={setSection}
                refreshArchive={refresh}
                target={linked}
                clearTarget={() => setLinked(null)}
                openReflectionCard={openReflectionCard}
                openComparisonReceipt={(id, location) => setLinked({ ...location, kind: "comparison", id, local: true })}
                openSavedSource={(id) => {
                  navigate("sources");
                  openSource(id);
                }}
              />
            )}
            {page === "persona" && (
              <PersonaSheet
                    key={space}
                    api={api}
                    sources={archive.sources}
                    openPortrait={() => navigate("reflection", "portrait")}
                    writes={personaWrites}
                  />
            )}
            {page === "neuro" && <Neuro />}
            {page === "agents" && <Agents key={space} api={api} busy={busy} act={act} personal={space === "personal"} />}
            {page === "privacy" && (
              <Frame title={t("Mis datos", "My data")}>
                <div className="d-settings">
                  <section>
                    <h2>{t("Llevarte el archivo", "Take the archive with you")}</h2>
                    <div>
                      <div className="button-row">
                        <button type="button" className="h-btn h-btn-1" disabled={busy} onClick={() => act(() => download("json"))}>
                          <Download size={16} />{t("Exportar JSON", "Export JSON")}
                        </button>
                        <button type="button" className="h-btn" disabled={busy} onClick={() => act(() => download("md"))}>Markdown</button>
                      </div>
                      <p>{t(
                        "El JSON se puede restaurar. Ninguno de los dos incluye el retrato, los detalles de expresión ni las conversaciones.",
                        "The JSON can be restored. Neither includes the portrait, the expression details or the conversations.",
                      )}</p>
                    </div>
                  </section>
                  <section>
                    <h2>{t("Restaurar una copia", "Restore a backup")}</h2>
                    <div>
                      <label
                          className={
                            "h-btn upload-button " +
                            (archive.sources.length ? "disabled" : "")
                          }
                        >
                          {t("Elegir archivo JSON", "Choose JSON file")}
                          <input
                            aria-label={t("Restaurar JSON", "Restore JSON")}
                            type="file"
                            accept=".json,application/json"
                            disabled={busy || archive.sources.length > 0}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (file)
                                act(async () => {
                                  if (file.size > 8_000_000)
                                    throw Error("file_too_large");
                                  let data;
                                  try {
                                    data = JSON.parse(await file.text());
                                  } catch {
                                    throw Error("invalid_archive");
                                  }
                                  await api("/restore", data);
                                  await refresh();
                                  setNotice(
                                    t(
                                      "Archivo restaurado.",
                                      "Archive restored.",
                                    ),
                                  );
                                });
                            }}
                          />
                        </label>
                      {archive.sources.length > 0 && <p>{t(
                        "Solo se restaura en un archivo vacío: este tiene fuentes.",
                        "A backup is only restored into an empty archive: this one has sources.",
                      )}</p>}
                    </div>
                  </section>
                  <section>
                    <h2>{t("Borrar", "Delete")}</h2>
                    <div>
                      <button type="button" className="h-btn" onClick={() => navigate("sources")}>{t("Ir a las fuentes", "Go to sources")}</button>
                      <p>{t(
                        "Se borra fuente a fuente, con sus afirmaciones y sus revisiones. Las copias descargadas no se tocan.",
                        "Sources are deleted one by one, with their claims and reviews. Downloaded copies are not touched.",
                      )}</p>
                    </div>
                  </section>
                  <section>
                    <h2>{t("Dónde está", "Where it is")}</h2>
                    <div>
                      <p>{t("En este equipo, sin telemetría y sin cifrar.", "On this device, without telemetry and unencrypted.")}</p>
                      <p>{t(
                        "Una IA conectada lee el contexto que le permitas y lo procesa con su proveedor.",
                        "A connected AI reads the context you allow and processes it with its provider.",
                      )}</p>
                    </div>
                  </section>
                </div>
              </Frame>
            )}
          </>
        )}
      </Notices.Provider>
    </Shell>
  );
}

const shortDay = (value: string, lang: Language) => {
  const day = new Date(value);
  return Number.isNaN(day.getTime()) ? "" : day.toLocaleDateString(lang === "es" ? "es-ES" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
};

/** What Ctrl K finds in this archive while something is typed. */
function useArchiveSearch(archive: Archive, group: string, go: (hash: string) => void) {
  const t = useText();
  const now = useRef({ archive, group, go, t });
  now.current = { archive, group, go, t };
  useEffect(() => {
    let drop: (() => void) | undefined;
    const ready = () => {
      drop?.();
      const shared = (window as unknown as { hoardGestures?: { provide?: (id: string, find: (text: string) => unknown[]) => () => void } }).hoardGestures;
      drop = shared?.provide?.("dorian-archive", (text) => {
        const needle = foldSourceText(text.trim());
        if (needle.length < 2) return [];
        const { archive: { claims, sources }, group: name, go: open, t: say } = now.current;
        const row = (kind: string, id: string, title: string, detail: string) => ({
          id: kind + ":" + id, group: name, title, detail, icon: "document", always: true, weight: 6,
          run: () => open(`#/${kind}/${encodeURIComponent(id)}`),
        });
        return [
          ...claims.filter((claim) => foldSourceText(claim.text).includes(needle)).slice(0, 5)
            .map((claim) => row("claim", claim.id, claim.text.slice(0, 120), "")),
          ...sources.filter((source) => foldSourceText(source.title + "\n" + source.author + "\n" + source.text).includes(needle)).slice(0, 4)
            .map((source) => row("source", source.id, source.title, authorName(source.author, say))),
        ];
      });
    };
    ready();
    document.addEventListener("hoard-gestures", ready);
    return () => {
      drop?.();
      document.removeEventListener("hoard-gestures", ready);
    };
  }, []);
}
type Actions = {
  api: API;
  busy: boolean;
  act: (fn: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<unknown>;
};
function ClaimDetail({
  claim,
  reviewId,
  source,
  archive,
  openReflectionCard,
  api,
  busy,
  act,
  refresh,
}: Actions & { claim: Claim; reviewId?: string; source: Source; archive: Archive; openReflectionCard: (id: string) => void }) {
  const t = useText(),
    [correcting, setCorrecting] = useState(false),
    [reason, setReason] = useState("");
  useEffect(() => {
    setCorrecting(false);
    setReason("");
  }, [claim.id]);
  useEditorContext(() =>
    correcting
      ? editorSnapshot("claim-correction", claim.id, { reason: "" }, { reason })
      : null,
  );
  return (
    <>
      <Status state={claim.state} />
      <p className="detail-text"><FamilyText text={claim.text} /></p>
      <CopyFamilyAddress key={claim.id} kind="claim" id={claim.id} />
      <h3>{t("Cita original", "Original quote")}</h3>
      <blockquote><FamilyText text={claim.quote} /></blockquote>
      {claim.state === "confirmed" && claim.kind !== "fiction" && (
        <button className="h-btn" disabled={busy} onClick={() => act(async () => {
          const card = await api<{ id: string }>(
            "/claims/" + encodeURIComponent(claim.id) + "/reflection-card", {},
          );
          openReflectionCard(card.id);
        })}>
          <BookOpen size={16} />
          {t("Llevar al reflejo", "Add to the reflection")}
        </button>
      )}
      <FileFamilyItem key={claim.id} api={api} id={claim.id} kind="quote" />
      {["attributed", "assistant"].includes(source.kind)
        && /^hoard:\/\/links\/(link|document)\//.test(source.text.trimEnd().split("\n").at(-1)?.trim() ?? "")
        && <FileFamilyItem key={claim.id + "-highlight"} api={api} id={claim.id} kind="highlight" />}
      <dl>
        <dt>{t("Fuente", "Source")}</dt>
        <dd><a href={`#/source/${encodeURIComponent(source.id)}`}>{source.title}</a></dd>
        <dt>{t("Atribución", "Attribution")}</dt>
        <dd>
          {authorName(source.author, t)}, {t(...kindLabels[claim.kind])}
        </dd>
        <dt>{t("Se refiere a", "Subject")}</dt>
        <dd>
          {claim.subject === "owner"
            ? t("Propietario", "Owner")
            : t("Otra persona", "Another person")}
        </dd>
        <dt>{t("Validez", "Validity")}</dt>
        <dd>{claim.valid_from || claim.valid_to
          ? (claim.valid_from ?? t("Inicio sin precisar", "Unspecified start")) + " / " + (claim.valid_to ?? t("Sin fecha de fin", "No end date"))
          : t("Sin precisar", "Unspecified")}</dd>
      </dl>
      {claim.kind !== "owner_statement" && (
        <p className="small-note">
          {t("Confirmarla no la convierte en declaración propia.", "Confirming it does not make it an own statement.")}
        </p>
      )}
      {claim.dependencies.length > 0 && (
        <>
          <h3>{t("Depende de", "Depends on")}</h3>
          {claim.dependencies.map((id) => (
            <p key={id} className="small-note">
              {archive.claims.find((c) => c.id === id)?.text ?? id}
            </p>
          ))}
        </>
      )}
      <div className="review-actions">
        {!["confirmed", "rejected", "superseded"].includes(claim.state) && (
          <button
            className="h-btn h-btn-1"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await api("/claims/" + claim.id + "/review", {
                  state: "confirmed",
                });
                await refresh();
              })
            }
          >
            <Check size={16} />
            {t("Confirmar", "Confirm")}
          </button>
        )}
        {claim.state !== "rejected" && (
          <button
            className="h-btn"
            disabled={busy}
            onClick={() => setCorrecting(!correcting)}
          >
            {t("Corregir", "Correct")}
          </button>
        )}
      </div>
      {correcting && (
        <form
          className="correction-form"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              await api("/claims/" + claim.id + "/correct", { reason });
              await refresh();
              setCorrecting(false);
            });
          }}
        >
          <label>
            {t("¿Qué está mal entendido?", "What was misunderstood?")}
            <textarea className="h-campo"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={2000}
            />
          </label>
          <p className="small-note">
            {t(
              "La afirmación se rechaza y lo que depende de ella queda en discusión.",
              "The claim is rejected and whatever depends on it becomes disputed.",
            )}
          </p>
          <button className="h-btn h-btn-1" disabled={busy}>
            {t("Guardar corrección", "Save correction")}
          </button>
        </form>
      )}
      <details className="history">
        <summary>{t("Historial de revisión", "Review history")}</summary>
        {archive.events
          .filter((e) => e.claim_id === claim.id)
          .map((e) => (
            <p key={e.id} id={"review-" + e.id} tabIndex={reviewId === e.id ? -1 : undefined}>
              <span>
                {e.created_at.slice(0, 10)},{" "}
                {e.action === "dependency_invalidated"
                  ? t("Dependencia invalidada", "Dependency invalidated")
                  : e.action === "proposed"
                    ? t("Propuesta", "Proposed")
                    : e.action === "confirmed"
                      ? t("Confirmada", "Confirmed")
                      : e.action === "rejected"
                        ? t("Rechazada", "Rejected")
                        : e.action}
              </span>
              {e.reason && <span><FamilyText text={e.reason} /></span>}
            </p>
          ))}
      </details>
    </>
  );
}
function SourceForm({
  api,
  busy,
  act,
  cancel,
  saved,
}: Omit<Actions, "refresh"> & {
  cancel: () => void;
  saved: (id: string) => Promise<void>;
}) {
  const t = useText(),
    [title, setTitle] = useState(""),
    [text, setText] = useState(""),
    [kind, setKind] = useState("owner_statement"),
    [author, setAuthor] = useState("");
  useEditorContext(() =>
    editorSnapshot(
      "source-new",
      null,
      { title: "", text: "", kind: "owner_statement", author: "" },
      { title, text, kind, author },
    ),
  );
  return (
    <form
      className="source-form"
      onSubmit={(e) => {
        e.preventDefault();
        act(async () => {
          const s = await api<Source>("/sources", {
            title,
            text,
            kind,
            author: author || t("Propietario", "Owner"),
          });
          await saved(s.id);
        });
      }}
    >
      <label>
        {t("Título", "Title")}
        <input className="h-campo"
          autoFocus
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t(
            "Una decisión, una conversación, una nota…",
            "A decision, a conversation, a note…",
          )}
        />
      </label>
      <div className="form-two">
        <label>
          {t(
            "¿De dónde vienen estas palabras?",
            "Where do these words come from?",
          )}
          <select className="h-sel" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(kindLabels)
              .filter(([k]) => k !== "inference")
              .map(([k, labels]) => (
                <option key={k} value={k}>
                  {t(...labels)}
                </option>
              ))}
          </select>
        </label>
        <label>
          {t("Autor", "Author")}
          <input className="h-campo"
            value={author}
            maxLength={200}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder={t("Propietario", "Owner")}
          />
        </label>
      </div>
      <label>
        {t("Texto original", "Original text")}
        <textarea
          required
          className="h-campo large-textarea"
          value={text}
          maxLength={100000}
          onChange={(e) => setText(e.target.value)}
          placeholder={t(
            "Pega aquí el fragmento que quieres conservar.",
            "Paste the passage you want to preserve here.",
          )}
        />
      </label>
      <div className="form-bottom">
        <label className="h-btn upload-button">
          <Upload size={16} />
          {t("Importar TXT o Markdown", "Import TXT or Markdown")}
          <input
            type="file"
            accept=".txt,.md,text/plain,text/markdown"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f)
                act(async () => {
                  if (f.size > 400000) throw Error("file_too_large");
                  setText((await f.text()).slice(0, 100000));
                  if (!title) setTitle(f.name);
                });
            }}
          />
        </label>
        <button type="button" className="h-btn h-btn-0" onClick={cancel}>{t("Cancelar", "Cancel")}</button>
        <button className="h-btn h-btn-1" disabled={busy}>{t("Guardar fuente", "Save source")}</button>
      </div>
    </form>
  );
}
function SourceDetail({
  source,
  archive,
  api,
  busy,
  act,
  refresh,
  openReflectionCard,
  backToSources,
  removed,
}: Actions & {
  source: Source;
  archive: Archive;
  openReflectionCard: (id: string) => void;
  backToSources: () => void;
  removed: (message?: string) => void;
}) {
  const t = useText(),
    [quote, setQuote] = useState(""),
    [interpret, setInterpret] = useState(""),
    [subject, setSubject] = useState("owner"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [parent, setParent] = useState(""),
    [deletion, setDeletion] = useState<{
      claims: number;
      cards?: number;
      turns?: number;
      preference_models?: number;
    } | null>(null),
    [savedClaimId, setSavedClaimId] = useState<string>();
  const originalRef = useRef<HTMLPreElement>(null);
  const quoteRef = useRef<HTMLTextAreaElement>(null);
  const [selectedQuote, setSelectedQuote] = useState("");
  const sourceClaims = archive.claims.filter((claim) => claim.source_id === source.id);
  const origin = source.text.trimEnd().split(/\r?\n/).at(-1)?.trim();
  const originalTurn = source.kind === "assistant" && origin?.startsWith("hoard://dorian/turn/")
    ? linkedItem("#" + origin.slice("hoard://dorian".length))
    : null;

  useEffect(() => {
    function readSelection() {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const text = range.toString();
      setSelectedQuote(
        originalRef.current?.contains(range.commonAncestorContainer) &&
          text.trim() && text.length <= 2000 && source.text.includes(text) ? text : "",
      );
    }
    document.addEventListener("selectionchange", readSelection);
    return () => document.removeEventListener("selectionchange", readSelection);
  }, [source.text]);

  useEditorContext(() =>
    editorSnapshot(
      "claim-new",
      null,
      { quote: "", interpretation: "", subject: "owner", valid_from: "", valid_to: "", depends_on: "" },
      { quote, interpretation: interpret, subject, valid_from: from, valid_to: to, depends_on: parent },
      { for_object: { kind: "source", object_id: source.id } },
    ),
  );
  return (
    <section className="source-detail" id="source-detail" tabIndex={-1} aria-labelledby="source-title">
      <button type="button" className="h-btn h-btn-0 source-back" onClick={backToSources}>
        <ArrowLeft size={16} aria-hidden="true" />
        {t("Volver a tus fuentes", "Back to your sources")}
      </button>
      <h2 id="source-title">{source.title}</h2>
      <CopyFamilyAddress kind="source" id={source.id} />
      {originalTurn && (
        <a className="h-btn h-btn-0" href={`#/turn/${encodeURIComponent(originalTurn.id)}`}>
          {t("Volver al turno de origen", "Return to the original turn")}
        </a>
      )}
      <p className="muted">
        {authorName(source.author, t)}, {t(...kindLabels[source.kind])}
      </p>
      {["attributed", "assistant"].includes(source.kind) && (
        <PublishSourceReference key={source.id} source={source} api={api} />
      )}
      <pre ref={originalRef} className="source-original" data-hoard-links="on"><FamilyText text={source.text} /></pre>
      <details className="family-sources">
        <summary>{t("Afirmaciones de esta fuente", "Claims from this source")} ({sourceClaims.length})</summary>
        {sourceClaims.length ? (
          <ul className="family-source-results">
            {sourceClaims.map((claim) => (
              <li key={claim.id}>
                <Status state={claim.state} />{" "}
                <a href={`#/claim/${encodeURIComponent(claim.id)}`}>
                  {claim.text.length > 140 ? claim.text.slice(0, 140) + "…" : claim.text}
                </a>
              </li>
            ))}
          </ul>
        ) : <p>{t("Todavía no hay afirmaciones.", "There are no claims yet.")}</p>}
      </details>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => {
            const claim = await api<Claim>("/claims", {
              source_id: source.id,
              text: interpret.trim() || quote,
              quote,
              kind: interpret.trim() ? "inference" : source.kind,
              subject,
              valid_from: from || null,
              valid_to: to || null,
              dependencies: parent ? [parent] : [],
            });
            await refresh();
            setSavedClaimId(claim.id);
            setQuote("");
            setInterpret("");
          });
        }}
      >
        <h3>{t("Proponer una afirmación", "Propose a claim")}</h3>
        <button type="button" className="h-btn" disabled={!selectedQuote} onClick={() => {
          setQuote(selectedQuote);
          setSelectedQuote("");
          setSavedClaimId(undefined);
          quoteRef.current?.focus();
        }}>
          {t("Usar selección como cita", "Use selection as quote")}
        </button>
        <label>
          {t("Cita literal de esta fuente", "Verbatim quote from this source")}
          <textarea className="h-campo"
            ref={quoteRef}
            required
            maxLength={2000}
            value={quote}
            onChange={(e) => {
              setQuote(e.target.value);
              setSavedClaimId(undefined);
            }}
          />
        </label>
        <label>
          {t("Interpretación opcional", "Optional interpretation")}
          <textarea className="h-campo"
            maxLength={2000}
            value={interpret}
            onChange={(e) => setInterpret(e.target.value)}
            placeholder={t(
              "Déjalo vacío para conservar la cita literal.",
              "Leave empty to preserve the verbatim quote.",
            )}
          />
        </label>
        <div className="form-two">
          <label>
            {t("Desde", "From")}
            <input className="h-campo"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            {t("Hasta", "Until")}
            <input className="h-campo"
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
        <label>
          {t("Se refiere a", "Subject")}
          <select className="h-sel" value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="owner">{t("Propietario", "Owner")}</option>
            <option value="other">{t("Otra persona", "Another person")}</option>
          </select>
        </label>
        {interpret && (
          <label>
            {t("Depende de una afirmación", "Depends on a claim")}
            <select className="h-sel" value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">
                {t("Solo de esta fuente", "Only this source")}
              </option>
              {archive.claims.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.text.slice(0, 90)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="button-row">
          <button className="h-btn h-btn-1" disabled={busy}>
            {t("Enviar a revisión", "Send for review")}
          </button>
          {source.kind !== "fiction" && (
            <button type="button" className="h-btn" disabled={busy || !quote.trim()}
              onClick={() => act(async () => {
                const card = await api<{ id: string }>("/reflection/cards", {
                  kind: "memory",
                  title: source.title,
                  text: quote,
                  source_id: source.id,
                  attribution: source.kind,
                  author: Array.from(source.author).slice(0, 100).join(""),
                });
                openReflectionCard(card.id);
              })}>
              <BookOpen size={16} aria-hidden="true" />
              {t("Crear ficha en el reflejo", "Create reflection card")}
            </button>
          )}
        </div>
        {savedClaimId && (
          <p className="success-text" role="status">
            {t("Propuesta guardada.", "Proposal saved.")}{" "}
            <a href={`#/claim/${encodeURIComponent(savedClaimId)}`}>
              {t("Revisar esta afirmación", "Review this claim")}
            </a>
          </p>
        )}
      </form>
      <SourceFollowUps source={source} api={api} />
      <RelatedSources sourceId={source.id} api={api} />
      <div className="source-danger">
        {!deletion ? (
          <button
            className="h-btn h-btn-0 h-btn-x"
            disabled={busy}
            onClick={() =>
              act(async () =>
                setDeletion(await api("/sources/" + source.id + "/deletion")),
              )
            }
          >
            <Trash2 size={16} />
            {t("Revisar borrado de fuente", "Review source deletion")}
          </button>
        ) : (
          <>
            <p>
              {t("Se eliminarán esta fuente y", "This source and")}{" "}
              <strong>{deletion.claims}</strong>{" "}
              {t(
                "afirmaciones o derivados, junto con sus revisiones.",
                "claims or derivatives, along with their reviews.",
              )}
            </p>
            {Boolean(
              deletion.cards || deletion.turns || deletion.preference_models,
            ) && (
              <p>
                {t(
                  `También se retirarán ${deletion.cards ?? 0} fichas del reflejo, ${deletion.turns ?? 0} respuestas guardadas y ${deletion.preference_models ?? 0} modelos de preferencias derivados.`,
                  `This also removes ${deletion.cards ?? 0} reflection entries, ${deletion.turns ?? 0} saved answers and ${deletion.preference_models ?? 0} derived preference models.`,
                )}
              </p>
            )}
            <div className="button-row">
              <button
                className="h-btn h-btn-x h-lleno"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const result = await api<{ family_reference?: { ok: boolean; queued?: boolean } }>(
                      "/sources/" + source.id, undefined, "DELETE",
                    );
                    await refresh();
                    const reference = result.family_reference;
                    removed(reference?.queued
                      ? t("Retirada de la referencia en cola.", "Reference withdrawal queued.")
                      : reference?.ok === false
                        ? t("No se ha podido retirar la referencia de la memoria.", "Could not withdraw the reference from memory.")
                        : undefined);
                  })
                }
              >
                {t("Eliminar definitivamente", "Delete permanently")}
              </button>
              <button className="h-btn" onClick={() => setDeletion(null)}>
                {t("Cancelar", "Cancel")}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
