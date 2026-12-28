// Que rapporte un achat de bennes ou de camions ? Calcul seul, sans écran ni réseau.
export const JOURS_MOIS = 30.4, JOURS_OUVRES = 21;

/**
 * Une rotation : une benne posée, remplie, enlevée, pesée. Tout est compté par mois.
 * h : rotations et rotationsVol (faites, en tout et pour cette taille), bennes et rotBenne (pour cette taille), camions, arretsJour, arretsRot,
 *     demande (rotations en plus que des clients prendraient), marge (par rotation), achatBennes, achatCamions, prixBenne, prixCamion, fraisCamion.
 * Un achat ne rapporte que s'il élargit ce qui bloque : la demande, les bennes ou les camions.
 */
export function simule(h) {
  const placeBennes = n => Math.max(0, (h.bennes + n) * h.rotBenne - h.rotationsVol);
  const placeCamions = n => Math.max(0, (h.camions + n) * h.arretsJour * JOURS_OUVRES / h.arretsRot - h.rotations);
  const enPlus = (b, c) => Math.min(h.demande, placeBennes(b), placeCamions(c));
  const deja = enPlus(0, 0), pb = placeBennes(0), pc = placeCamions(0);
  const option = (cle, b, c) => {
    const rotations = enPlus(b, c) - deja, prix = b * h.prixBenne + c * h.prixCamion, gain = rotations * h.marge - c * h.fraisCamion;
    return { cle, bennes: b, camions: c, prix, rotations, gain, mois: gain > 0 ? prix / gain : null };
  };
  const B = h.achatBennes, C = h.achatCamions;
  const options = [B && option('bennes', B, 0), C && option('camions', 0, C), B && C && option('deux', B, C)].filter(Boolean);
  // Les virgules flottantes ne doivent pas faire acheter une benne de trop.
  const manque = (besoin, a) => Math.max(0, Math.ceil(besoin - a - 1e-9));
  return {
    deja, options,
    frein: h.demande <= Math.min(pb, pc) ? 'demande' : pb === pc ? 'deux' : pb < pc ? 'bennes' : 'camions',
    faut: { bennes: manque((h.rotationsVol + h.demande) / h.rotBenne, h.bennes), camions: manque((h.rotations + h.demande) * h.arretsRot / (h.arretsJour * JOURS_OUVRES), h.camions) },
    meilleure: options.filter(o => o.mois !== null).sort((a, b) => a.mois - b.mois)[0] ?? null,
  };
}
