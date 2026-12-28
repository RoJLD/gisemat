// Que devient un rachat, mois par mois ? Calcul seul, sans écran ni réseau. Avant impôt et sans emprunt.
const DEBUT = 3, MAX = 180;

/**
 * h : prix, ebe (par an), marge (par an, ce que rapportent les clients de l'exploitation), economies (par an, si tout se passe bien), fusion (coût total).
 * s : perte (% de clients perdus), atteint (% des économies obtenues), duree (mois pour y arriver).
 * Les clients partent dès le premier mois. Les économies commencent après trois mois. Le coût de fusion est étalé sur un an.
 */
export function trajet(h, s) {
  const L = [-h.prix], annuel = h.ebe - h.marge * s.perte / 100 + h.economies * s.atteint / 100;
  for (let m = 1; m <= MAX; m++) {
    const part = Math.min(1, Math.max(0, (m - DEBUT) / Math.max(1, s.duree - DEBUT)));
    L.push(L.at(-1) + (h.ebe - h.marge * s.perte / 100 + h.economies * s.atteint / 100 * part) / 12 - (m <= 12 ? h.fusion / 12 : 0));
  }
  const i = L.findIndex((x, m) => m > 0 && x >= -1e-6);
  return { cumul: L, annuel, creux: Math.min(...L), mois: i < 0 ? null : i };
}
export const SEUL = { perte: 0, atteint: 0, duree: 1 };
export function compare(h, scenarios) {
  return { seul: trajet({ ...h, fusion: 0 }, SEUL), scenarios: scenarios.map(s => ({ ...s, ...trajet(h, s) })), max: MAX };
}
