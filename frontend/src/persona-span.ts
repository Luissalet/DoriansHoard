export type Span = { start: number; end: number };

// Textareas count UTF-16 units and normalise CRLF. The service counts code points
// in the untouched source. A boundary inside a surrogate pair is not selectable.
export function sourceSpan(text: string, start: number, end: number): Span | null {
  if (end <= start) return null;
  let codePoints = 0;
  let displayed = 0;
  let first: number | undefined;
  for (const [character] of text.matchAll(/\r\n|./gsu)) {
    if (displayed === start) first = codePoints;
    if (displayed === end) break;
    const crlf = character === "\r\n";
    displayed += crlf ? 1 : character.length;
    codePoints += crlf ? 2 : 1;
  }
  return displayed === end && first !== undefined ? { start: first, end: codePoints } : null;
}
