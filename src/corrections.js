import { Refus } from './refus.js';
import * as m from './metier.js';

const jour = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
const kg = n => `${Number(n).toLocaleString('fr-FR')} kg`, dechet = k => m.DECHETS[k] ?? k;
/** Ce qui peut être corrigé : le titre de l'étape, comment écrire la valeur, et qui la voit. */
const CHAMPS = {
  adresse: ['Adresse corrigée'], contactNom: ['Personne sur place corrigée'], contactTel: ['Mobile corrigé'], vol: ['Taille corrigée', v => `${v} m³`], dechet: ['Déchet corrigé', dechet],
  prix: ['Prix corrigé', v => `${Number(v).toLocaleString('fr-FR')} € HT`, 'prix'], benne: ['Numéro de benne corrigé'], poseLe: ['Date de pose corrigée', v => jour(Number(v))],
  pose: ['Pose annulée', v => { const p = JSON.parse(v); return `${p.num}, notée le ${jour(p.le)}${p.receptionne ? `, reçue par ${p.receptionne}` : ''}`; }],
  exutoire: ['Exutoire corrigé', undefined, 'pesee'], ticket: ['Numéro de bon corrigé', undefined, 'pesee'], traitement: ['Code de traitement corrigé', undefined, 'pesee'],
  plein: ['Poids plein corrigé', kg, 'pesee'], vide: ['Poids vide corrigé', kg, 'pesee'], constate: ['Déchet constaté corrigé', dechet, 'pesee'],
};

/** Garde l'ancienne et la nouvelle valeur, l'auteur et la date. La base refuse ensuite de changer ou d'effacer cette ligne. */
export function trace(db, x, c, champs) {
  for (const [champ, [avant, apres]] of Object.entries(champs)) if (String(avant ?? '') !== String(apres ?? ''))
    db.ajoute('corrections', { commande: c.id, organisation: x.u.organisation, utilisateur: x.u.id, par: x.u.nom, champ, avant: String(avant ?? ''), apres: String(apres ?? ''), le: x.t });
}

/** Les corrections qu'une personne peut lire, sous forme d'étapes. */
export function lues(db, commande, v, prix) {
  return db.tous('SELECT * FROM corrections WHERE commande=? ORDER BY id', commande).flatMap(r => {
    const [quoi, ecrit = s => s, qui = 'suivi'] = CHAMPS[r.champ];
    if (!(qui === 'prix' ? v.suivi && prix : v[qui])) return [];
    const dit = s => (s === '' ? 'vide' : ecrit(s));
    return [{ le: r.le, quoi, detail: `Avant : ${dit(r.avant)}.${r.champ === 'pose' ? '' : ` Maintenant : ${dit(r.apres)}.`}`, organisation: r.organisation, par: r.par }];
  });
}

/** Le jour où la benne a vraiment été posée. On ne connaît que le jour : midi environ. */
export function jourDePose(db, c, j, t) {
  const auj = m.jourDe(t), d = Date.parse(j + 'T11:00:00Z');
  if (!/^\d{4}-\d\d-\d\d$/.test(j) || Number.isNaN(d) || new Date(d).toISOString().slice(0, 10) !== j) throw new Refus('Vérifie la date de pose.');
  if (j > auj) throw new Refus('La date de pose est dans le futur.');
  if (m.ecart(j, auj) > 366) throw new Refus('La date de pose a plus d’un an. Vérifie-la.');
  const avant = db.un('SELECT max(enleveLe) AS le FROM commandes WHERE benne=? AND id<>?', c.benne, c.id).le;
  if (avant && m.jourDe(avant) > j) throw new Refus(`Ce jour-là, cette benne était encore sur un autre chantier, jusqu’au ${jour(avant)}.`);
  return Math.min(t, Math.max(d, avant ?? 0));
}
