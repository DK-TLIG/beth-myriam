/** Shortens text to at most `max` characters, cutting at a word boundary and
 *  adding "…". Line breaks and repeated spaces are collapsed first. */
export function clip(text: string | undefined, max = 230): string {
  const s = (text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const end = cut.lastIndexOf(" ");
  return `${(end > max * 0.6 ? cut.slice(0, end) : s.slice(0, max)).replace(/[\s.,;:–-]+$/, "")}…`;
}
