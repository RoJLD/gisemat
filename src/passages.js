import { jourDe } from './metier.js';
import { distance, exacte } from './lieux.js';
import { Refus } from './refus.js';

const PROCHE = 10 * 60e3, HEURE = 36e5, UUID = /^[0-9a-f-]{36}$/;
/** À combien de mètres du chantier était le chauffeur, s'il partageait sa position à cet instant. Sa position elle-même n'est pas recopiée. */
function eloignement(db, utilisateur, adresse, le) {
  const ou = exacte(db, adresse);
  const p = ou && db.un(`SELECT p.lat, p.lon FROM positions p JOIN suivis s ON s.id=p.ref WHERE p.objet='suivi' AND s.utilisateur=? AND p.le BETWEEN ? AND ? ORDER BY abs(p.le-?) LIMIT 1`, utilisateur, le - PROCHE, le + PROCHE, le);
  return p ? Math.round(distance(p, ou) * 1000) : null;
}
/** La photo d'un passage p ne vaut preuve que si elle montre ce problème, à moins d'une heure du passage, et si la commande n'a pas deux fois la même image. */
const PREUVE = `EXISTS (SELECT 1 FROM photos f WHERE f.id=p.photo AND f.commande=p.commande AND f.moment='Problème' AND abs(f.le-p.le)<=${HEURE}
  AND NOT EXISTS (SELECT 1 FROM photos g WHERE g.commande=f.commande AND g.id<>f.id AND g.contenu=f.contenu))`;
/** Le chauffeur est venu et repart sans avoir pu travailler. La photo peut arriver plus tard, quand il capte. Rien n'est facturé ici. */
export function notePassage(db, x, c, { type, note, photo }) {
  if (typeof photo !== 'string' || !UUID.test(photo)) throw new Refus('Prends une photo : elle sert de preuve au passage à vide.');
  if (db.un('SELECT 1 FROM passagesVides WHERE photo=?', photo)) throw new Refus('Cette photo sert déjà à un autre passage. Prends-en une nouvelle.', 409);
  // L'heure vient du téléphone. Personne n'a pu se déplacer avant la commande.
  const le = Math.max(x.le, c.cree);
  // Un seul par jour et par commande. Le problème, lui, reste signalé.
  if (db.tous('SELECT le FROM passagesVides WHERE commande=?', c.id).some(p => jourDe(p.le) === jourDe(le))) return false;
  db.ajoute('passagesVides', { commande: c.id, type, note, photo, metres: eloignement(db, x.u.id, c.adresse, le), utilisateur: x.u.id, par: x.u.nom, le, recu: x.t });
  return true;
}
export const passagesDe = (db, c, prix) => db.tous(`SELECT p.id, p.type, p.note, p.le, p.recu, p.metres, p.etat, p.montant, ${PREUVE} AS preuve, EXISTS (SELECT 1 FROM photos f WHERE f.id=p.photo) AS arrivee, p.photo FROM passagesVides p WHERE p.commande=? ORDER BY p.le`, c.id)
  .map(({ montant, preuve, arrivee, photo, recu, ...p }) => ({ ...p, photo: preuve ? photo : null, ...(arrivee && !preuve ? { refusee: true } : {}), ...(recu - p.le > HEURE ? { recu } : {}), ...(prix && montant !== null ? { montant } : {}) }));

/** Le bureau décide, au tarif connu le jour de la commande. Renvoie le nouveau total de la commande pour ses passages à vide. */
export function decide(db, x, c, id, facture) {
  const p = db.un('SELECT * FROM passagesVides WHERE id=? AND commande=?', id, c.id);
  if (!p) throw new Refus('Ce passage est introuvable.', 404);
  const etat = facture ? 'facture' : 'offert';
  if (p.etat === etat) throw new Refus('C’est déjà fait.', 409);
  if (facture) {
    if (c.fraisVide === null) throw new Refus('Cette commande a été passée avant tes frais de passage à vide : le client ne les connaissait pas.', 409);
    if (!c.fraisVide) throw new Refus('Tes frais de passage à vide étaient à 0 € pour cette commande.', 409);
    const f = db.un('SELECT contenu FROM photos WHERE id=?', p.photo);
    if (!f) throw new Refus('La photo du chauffeur n’est pas encore arrivée. Sans elle, il n’y a pas de preuve.', 409);
    // La même image envoyée pour un autre passage, même sur une autre commande, ne prouve rien.
    if (!db.un(`SELECT 1 FROM passagesVides p WHERE p.id=? AND ${PREUVE}`, p.id) || db.un('SELECT 1 FROM passagesVides q JOIN photos g ON g.id=q.photo JOIN commandes k ON k.id=q.commande WHERE k.prestataire=? AND q.id<>? AND g.contenu=?', c.prestataire, p.id, f.contenu)) throw new Refus('Cette photo ne prouve pas ce passage : elle a été prise à un autre moment ou déjà envoyée.', 409);
  }
  db.change('passagesVides', p.id, { etat, montant: facture ? c.fraisVide : null, decidePar: x.u.nom, decideLe: x.t });
  return db.un('SELECT coalesce(sum(montant),0) AS n FROM passagesVides WHERE commande=?', c.id).n;
}
