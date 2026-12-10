// These kinds are declared in the manifest and open inside the current owner workspace.
export const itemPages = {
  claim: "archive", source: "sources", review: "archive", subject: "archive",
  persona: "reflection", person: "reflection", card: "reflection", comparison: "reflection", conversation: "reflection", turn: "reflection",
  trial: "lab", "decision-example": "lab", "decision-trial": "lab",
} as const;

export type ItemKind = keyof typeof itemPages;
export type LinkedItem = { kind: ItemKind; id: string; local?: boolean; fromTurnId?: string; compareFromTurn?: boolean; caseKey?: string };

export function linkedItem(hash: string | null | undefined): LinkedItem | null {
  const match = /^#\/([a-z-]+)\/([^/?#]{1,200})(?:\?case=([^&#]+))?$/.exec(String(hash ?? ""));
  if (!match || !Object.hasOwn(itemPages, match[1])) return null;
  const kind = match[1] as ItemKind;
  const encodedCase = match[3];
  if (encodedCase && kind !== "comparison") return null;
  let id: string;
  let caseKey: string | undefined;
  try {
    id = decodeURIComponent(match[2]);
    if (encodedCase) caseKey = decodeURIComponent(encodedCase);
  } catch {
    return null;
  }
  if (id === "." || id === ".." || /[\x00-\x1f\x7f/\\]/.test(id) || !id.trim()) return null;
  return caseKey === undefined ? { kind, id } : { kind, id, caseKey };
}

export function comparisonHref(id: string, caseKey?: string): string {
  const target = "#/comparison/" + encodeURIComponent(id);
  return caseKey === undefined ? target : target + "?case=" + encodeURIComponent(caseKey);
}

export function familyUri(kind: ItemKind, id: string, locator?: string): string {
  const fragment = locator ? "#" + encodeURIComponent(locator).replace(/%3A/g, ":") : "";
  return `hoard://dorian/${kind}/${encodeURIComponent(id)}${fragment}`;
}
