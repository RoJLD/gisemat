// Le code collé sur une benne. L'adresse ouvre la page publique, et le numéro se lit aussi sans réseau.
export const ecritEtiquette = (origine, b) => `${origine}/benne#${b.jeton}.${encodeURIComponent(b.num)}`;
/** { num, jeton } ou null. Les premières étiquettes ne portaient que le numéro. */
export function litEtiquette(s) {
  if (s?.startsWith('UW:')) return { num: s.slice(3), jeton: null };
  const [, jeton, num] = s?.match(/^https?:\/\/[^/]+\/benne#([0-9a-f]{24})\.(.+)$/) ?? [];
  try { return jeton ? { num: decodeURIComponent(num), jeton } : null; } catch { return null; }
}
