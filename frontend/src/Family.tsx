import { createElement, useContext, useEffect, useRef, useState } from "react";
import { familyUri, ItemKind, LinkedItem } from "./open-uri";
import { API, Locale, useText } from "./shared";

type OpenResult = { ok: boolean; opened?: boolean; exact?: boolean; url?: string };

export async function openFamilyItem(api: API, uri: string, locator: string | null = null) {
  const gestures = (window as unknown as { hoardGestures?: { openMode?: () => string; arrive?: (answer: OpenResult) => unknown } }).hoardGestures;
  const result = await api<OpenResult>("/family/open", { uri, locator, start: true, mode: gestures?.openMode?.() });
  if (!result.ok || (!result.opened && !result.url)) throw Error("not_opened");
  // A phone, or a computer that is not the Hub's, has no window to bring: the page goes there itself (hoardGestures.arrive).
  if (!result.opened && result.url) {
    if (gestures?.arrive) gestures.arrive(result);
    else window.location.assign(result.url);
  }
  return result;
}

export function useFamilyArrival(target: LinkedItem | null, elementId: string | null, title: string) {
  const t = useText();
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (!target || !elementId) {
      setAnnouncement("");
      return;
    }
    const element = document.getElementById(elementId);
    if (!element) return;
    element.closest("details")?.setAttribute("open", "");
    element.setAttribute("data-hoard-arrived", "");
    element.focus({ preventScroll: true });
    element.scrollIntoView({
      // Something longer than the window is read from its start.
      block: element.offsetHeight > window.innerHeight * 0.7 ? "start" : "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    setAnnouncement(target.local
      ? t(`Abierto: ${title}`, `Opened: ${title}`)
      : t(`Abierto desde la familia: ${title}`, `Opened from the family: ${title}`));
    const timer = window.setTimeout(() => element.removeAttribute("data-hoard-arrived"), 4000);
    return () => {
      window.clearTimeout(timer);
      element.removeAttribute("data-hoard-arrived");
    };
  }, [target, elementId, title]);
  return <p className="family-sr-only" role="status">{announcement}</p>;
}

export function MissingFamilyItem({ back }: { back: () => void }) {
  const t = useText();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section className="family-missing" tabIndex={-1} ref={ref}>
      <h2>{t("Este elemento ya no está", "This item is no longer available")}</h2>
      <button className="h-btn" onClick={back}>{t("Volver a la lista", "Back to the list")}</button>
    </section>
  );
}

export function CopyFamilyAddress({ kind, id, locator, label }: {
  kind: ItemKind; id: string; locator?: string; label?: string;
}) {
  const t = useText();
  const [status, setStatus] = useState<"copied" | "failed">();
  const uri = familyUri(kind, id, locator);
  return (
    <div className="family-copy">
      <button type="button" className="h-btn h-btn-0" onClick={async () => {
        try {
          await navigator.clipboard.writeText(uri);
          setStatus("copied");
        } catch {
          setStatus("failed");
        }
      }}>{label ?? t("Copiar dirección", "Copy address")}</button>
      {status && <span role="status">{status === "copied" ? t("Dirección copiada.", "Address copied.") : uri}</span>}
    </div>
  );
}

export function FamilyText({ text }: { text: string }) {
  const lang = useContext(Locale);
  if (!text.toLowerCase().includes("hoard://")) return text;
  // The shared element manages its text nodes. Replace it when React receives different prose.
  return createElement("hoard-links", { key: text, lang, describe: "false" }, text);
}
