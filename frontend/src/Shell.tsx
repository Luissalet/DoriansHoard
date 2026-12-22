import { createContext, KeyboardEvent, ReactNode, Ref, useContext, useEffect } from "react";
import { ArrowLeft, Contrast, LucideIcon, Menu, Plus, Search } from "lucide-react";
import { Language, useText } from "./shared";
import { currentTheme, saveTheme } from "./theme";

type Gestures = { palette?: () => void; ctrlK?: boolean; actions?: (things: unknown[]) => PaletteItem[] };
export type PaletteItem = {
  id: string; title: string; keywords?: string; icon?: string; quiet?: boolean; weight?: number; run: () => void;
};
const gestures = () => ((window as unknown as { hoardGestures?: Gestures }).hoardGestures ??= {});
export const toggleTheme = () => saveTheme(currentTheme() === "light" ? "dark" : "light");

/** Ctrl K and the bar's search open the family's palette; here the app says what it can do. */
export function usePalette(items: PaletteItem[]) {
  useEffect(() => {
    const shared = gestures();
    shared.ctrlK = true;
    shared.actions = (things) => items.map((item) => ({ ...item, ...(things.length ? { quiet: true, weight: -3 } : { weight: 2 }) }));
  });
}

export type NavItem = {
  id: string; label: string; Icon: LucideIcon; here: boolean; count?: number; open: () => void; quiet?: boolean; disabled?: boolean;
};
export type NavGroup = { title: string; label?: string; items: NavItem[] };

/** What every page shows above its content: a message, an error, the demo space. */
export const Notices = createContext<ReactNode>(null);

const alongRows = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const row = (event.target as Element).closest<HTMLElement>(".d-row");
  if (!row) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".d-row")];
  const next = rows[rows.indexOf(row) + (event.key === "ArrowDown" ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
};

/** One page of the window: its tools, its content and, with a selection, its detail on the right. */
export function Frame({ title, tools, children, detail, detailLabel, detailId, detailRef, detailOpen, flat }: {
  title: string; tools?: ReactNode; children: ReactNode; flat?: boolean;
  detail?: ReactNode; detailLabel?: string; detailId?: string; detailRef?: Ref<HTMLElement>;
  /** On a phone the detail takes the page only when something was opened. */
  detailOpen?: boolean;
}) {
  const notices = useContext(Notices);
  return (
    <>
      <main id="main" className="h-centro" data-private="" tabIndex={-1} onKeyDown={alongRows}>
        <div className="h-herr d-herr"><h1>{title}</h1>{tools}</div>
        {notices}
        {flat ? children : <div className="h-rueda">{children}</div>}
      </main>
      {detail && (
        <aside ref={detailRef} id={detailId} tabIndex={-1} aria-label={detailLabel} className="h-inspector h-panel evidence-panel"
          data-open={detailOpen ? "" : undefined}>
          <div className="h-rueda">{detail}</div>
        </aside>
      )}
    </>
  );
}

export function Shell({ title, groups, tabs, menu, setMenu, back, lang, setLang, add, space, status, children }: {
  title: string; groups: NavGroup[]; tabs: NavItem[];
  menu: boolean; setMenu: (open: boolean) => void; back?: () => void;
  lang: Language; setLang: (lang: Language) => void; add: () => void;
  space: ReactNode; status: ReactNode; children: ReactNode;
}) {
  const t = useText();
  // The assistant's key stands beside the detail and above the tabs of a phone, never on their buttons.
  useEffect(() => {
    const place = () => {
      const root = document.documentElement, narrow = window.innerWidth <= 760;
      if (narrow) root.style.setProperty("--hoard-copilot-bottom", "64px");
      else root.style.removeProperty("--hoard-copilot-bottom");
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);
  const search = t("Buscar o hacer", "Search or do");
  return (
    <div className="h-app d-app" data-ve={menu ? "lateral" : undefined}>
      <header className="h-barra h-arriba">
        <a className="h-btn d-skip" href="#main" onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}>{t("Saltar al contenido", "Skip to content")}</a>
        <button type="button" className="h-btn h-btn-0 h-btn-i d-phone" aria-expanded={menu}
          aria-label={menu || back ? t("Volver", "Back") : t("Abrir secciones", "Open sections")}
          onClick={() => (menu ? setMenu(false) : back ? back() : setMenu(true))}>
          {menu || back ? <ArrowLeft size={18} /> : <Menu size={18} />}
        </button>
        <a className="d-brand" href="#" onClick={(event) => {
          event.preventDefault();
          groups[0].items[0].open();
        }}><i className="h-canal" /><b>Dorian</b></a>
        <b className="d-phone d-title h-corta">{title}</b>
        <button type="button" className="h-btn d-search" onClick={() => gestures().palette?.()}>
          <Search size={15} aria-hidden="true" /><span className="h-crece h-corta">{search}</span><kbd className="h-tecl">Ctrl K</kbd>
        </button>
        <div className="d-end">
          <button type="button" className="h-btn h-btn-0 h-btn-i d-phone" aria-label={search} onClick={() => gestures().palette?.()}>
            <Search size={18} />
          </button>
          <button type="button" className="h-btn h-btn-0 d-new" onClick={add} title={t("Nueva fuente", "New source")}>
            <Plus size={16} /><span>{t("Nueva fuente", "New source")}</span>
          </button>
          <button type="button" className="h-btn h-btn-0 h-btn-i" onClick={toggleTheme}
            aria-label={t("Claro u oscuro", "Light or dark")} title={t("Claro u oscuro", "Light or dark")}>
            <Contrast size={16} />
          </button>
          <select className="h-sel d-lang" aria-label="Language / Idioma" value={lang}
            onChange={(event) => setLang(event.target.value as Language)}>
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
        </div>
      </header>
      <aside className="h-lateral h-panel" aria-label={t("Secciones", "Sections")}>
        {groups.map((group) => (
          <nav key={group.title} className="d-group" aria-label={group.label ?? group.title}>
            <h2>{group.title}</h2>
            {group.items.map((item) => <NavRow key={item.id} item={item} />)}
          </nav>
        ))}
        <div className="d-group">{space}</div>
      </aside>
      {children}
      <footer className="h-estado h-barra h-abajo">{status}</footer>
      <nav className="d-tabs" aria-label={t("Secciones", "Sections")}>
        {tabs.map(({ id, label, Icon, here, open }) => (
          <button type="button" key={id} aria-current={here ? "page" : undefined} onClick={open}>
            <Icon size={18} strokeWidth={1.6} /><span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

function NavRow({ item: { label, Icon, here, count, quiet, open, disabled } }: { item: NavItem }) {
  return (
    <button type="button" className="h-fila" aria-current={here ? "page" : undefined} disabled={disabled} onClick={open}>
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
      <span className="h-crece">{label}</span>
      {!!count && <small aria-hidden={quiet || undefined}>{count}</small>}
    </button>
  );
}
