/** User-perceived character counting (emoji, Filipino diacritics, line breaks = 1 each). */
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

export function graphemes(text: string): string[] {
  if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
  return Array.from(text);
}

export function countGraphemes(text: string): number {
  return graphemes(text.replace(/\r\n/g, "\n")).length;
}

export function clampGraphemes(text: string, max: number): string {
  const g = graphemes(text.replace(/\r\n/g, "\n"));
  return g.length <= max ? g.join("") : g.slice(0, max).join("");
}

export const NOTE_LIMIT = 160;
