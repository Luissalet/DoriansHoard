// These kinds are declared in the manifest and open inside the current owner workspace.
export const itemPages = {
  claim: "archive", source: "sources", review: "archive", subject: "archive",
  persona: "reflection", person: "reflection", card: "reflection", comparison: "reflection", conversation: "reflection", turn: "reflection",
  trial: "lab", "decision-example": "lab", "decision-trial": "lab",
} as const;

export type ItemKind = keyof typeof itemPages;
export type LinkedItem = { kind: ItemKind; id: string; local?: boolean; fromTurnId?: string; compareFromTurn?: boolean };

export function linkedItem(hash: string | null | undefined): LinkedItem | null {
  const match = /^#\/([a-z-]+)\/([^/?#]{1,200})$/.exec(String(hash ?? ""));
  if (!match || !Object.hasOwn(itemPages, match[1])) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  if (id === "." || id === ".." || /[\x00-\x1f\x7f/\\]/.test(id) || !id.trim()) return null;
  return { kind: match[1] as ItemKind, id };
}

export function familyUri(kind: ItemKind, id: string): string {
  return `hoard://dorian/${kind}/${encodeURIComponent(id)}`;
}
