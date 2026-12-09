// Open by URI: the Hub opens a claim or a source of the archive at `#/claim/<id>` or `#/source/<id>`
// (`x-family.open` in faustus-plugin.json). The address only selects an item the archive already loaded for its
// owner; nothing is fetched, sent or asked for it.
export type LinkedItem = { kind: "claim" | "source"; id: string };

const ADDRESS = /^#\/(claim|source)\/([^/?#]{1,200})$/;

export function linkedItem(hash: string | null | undefined): LinkedItem | null {
  const match = ADDRESS.exec(String(hash ?? ""));
  if (!match) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  if (!id || id === "." || id === ".." || /[\s/\\]/.test(id)) return null;
  return { kind: match[1] as LinkedItem["kind"], id };
}
