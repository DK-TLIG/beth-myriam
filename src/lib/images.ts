import sizes from "../data/image-sizes.json";

const table = sizes as Record<string, [number, number]>;

/** Intrinsic width/height for an image under /uploads (empty if unknown). */
export function dims(src?: string): { width?: number; height?: number } {
  if (!src) return {};
  const s = table[decodeURI(src)];
  return s ? { width: s[0], height: s[1] } : {};
}
