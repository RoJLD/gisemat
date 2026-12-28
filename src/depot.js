import { FINALS } from './exutoires.js';
import { receveur } from './marche.js';

/**
 * Où part, par calcul, la matière des bennes vidées dans un dépôt. Les matières s'y mélangent : personne ne peut suivre une benne.
 * Règle : pour chaque matière, premier entré, premier sorti. Chaque kilo sorti n'est donc compté qu'une fois, pour un seul client.
 * Rend, par commande, les kilos par traitement final. inconnu : partis sans traitement final noté. depot : pas encore partis.
 */
export function partage(db, org) {
  const R = new Map(), files = {}, faits = [
    ...db.tous("SELECT id, constate AS dechet, net AS kg, peseLe AS le FROM commandes WHERE coalesce(confieA, prestataire)=? AND statut='terminee' AND exutoire IS NULL AND net>0", org),
    // La matière achetée passe par le même tas : elle prend sa place dans la file, sans appartenir à un client.
    ...db.tous("SELECT * FROM lots WHERE objet='matiere' AND statut='conclu' AND kgReel>0 AND (organisation=?1 OR preneur=?1)", org).filter(l => receveur(l) === org).map(l => ({ dechet: l.dechet, kg: l.kgReel, le: l.concluLe })),
    ...db.tous('SELECT dechet, kg, le, traitementFinal, 1 AS sort FROM sorties WHERE prestataire=? ORDER BY id', org),
  ].sort((a, b) => a.le - b.le || (a.sort ?? 0) - (b.sort ?? 0));
  for (const f of faits) {
    const file = files[f.dechet] ??= [];
    if (!f.sort) { const part = { depot: f.kg }; file.push(part); if (f.id) R.set(f.id, part); continue; }
    // Une pesée corrigée après coup peut laisser moins de matière que ce qui est sorti : le surplus n'est donné à personne.
    const vers = Object.hasOwn(FINALS, f.traitementFinal ?? '') ? f.traitementFinal : 'inconnu';
    for (let reste = f.kg; reste > 0 && file.length;) { const p = file[0], n = Math.min(reste, p.depot); p.depot -= n; p[vers] = (p[vers] ?? 0) + n; reste -= n; if (!p.depot) file.shift(); }
  }
  return R;
}
