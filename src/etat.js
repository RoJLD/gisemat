import { droitsDe, PROFILS, PROFILS_CLIENT } from './droits.js';
import { planning, stock } from './actions.js';
import { Refus } from './refus.js';
import * as m from './metier.js';

const PRIX = ['prix', 'locJour', 'prixSup', 'location', 'surpoids', 'tri', 'prixPrioEnl'];
const BASE = ['id', 'ref', 'statut', 'dechet', 'vol', 'adresse', 'cree'];
const SUIVI = ['client', 'source', 'contactNom', 'contactTel', 'sol', 'jour', 'creneau', 'jourDemande', 'prio', 'echangeDe', 'joursInclus', 'tonnesIncluses', 'motif', 'route', 'poseLe', 'receptionne', 'enlJour', 'enlCreneau', 'enlPrio', 'enleveLe'];
const PESEE = ['plein', 'vide', 'pleinPar', 'videPar', 'net', 'constate', 'peseLe'];
const garde = (c, ...listes) => Object.fromEntries(listes.flat().map(k => [k, c[k]]));

/** Tout ce que la personne a le droit de voir, et rien d'autre. */
export function etat(db, u, t = Date.now()) {
  if (u.plateforme) return etatPlateforme(db, u, t);
  const d = droitsDe(u), p = planning(db, u.prestataire);
  const vues = u.client ? null : {
    tout: d.commandes >= 1 || d.parc >= 1 || d.finances >= 1,
    camions: d.camions >= 1, bascule: d.bascule >= 1,
  };
  const fini = db.tous("SELECT * FROM commandes WHERE prestataire=? AND statut IN ('terminee','refusee','annulee') ORDER BY cree DESC LIMIT 1000", u.prestataire);
  const nums = new Map(db.tous('SELECT id, num FROM bennes WHERE prestataire=?', u.prestataire).map(b => [b.id, b.num]));
  const problemes = Map.groupBy(db.tous('SELECT p.* FROM problemes p JOIN commandes c ON c.id=p.commande WHERE c.prestataire=? AND p.regle=0 ORDER BY p.id', u.prestataire), x => x.commande);
  const commandes = [...p.commandes, ...fini].flatMap(c => {
    const listes = [BASE];
    if (u.client) {
      if (c.client !== u.client || (!d.prix && c.auteur !== u.id)) return [];
      listes.push(SUIVI, PESEE);
    } else {
      const roule = vues.camions && ['acceptee', 'pleine'].includes(c.statut), pese = vues.bascule && ['enlevee', 'terminee'].includes(c.statut);
      if (!vues.tout && !roule && !pese) return [];
      if (vues.tout || roule) listes.push(SUIVI);
      if (vues.tout || pese) listes.push(PESEE);
    }
    const o = garde(c, ...listes, d.prix ? PRIX : []);
    o.num = nums.get(c.benne) ?? null;
    if (listes.includes(SUIVI)) o.problemes = (problemes.get(c.id) ?? []).map(x => ({ type: x.type, note: x.note, le: x.le }));
    if (d.prix) o.total = m.total(c) + (c.statut === 'posee' ? m.locationDue(c, t) : 0);
    if (c.statut === 'posee') o.reste = c.joursInclus - m.ecart(m.jourDe(c.poseLe), m.jourDe(t));
    return [o];
  });
  const r = {
    moi: { id: u.id, nom: u.nom, client: !!u.client, droits: d, entreprise: db.un('SELECT nom FROM prestataires WHERE id=?', u.prestataire).nom },
    jour: m.jourDe(t), jours: m.joursReservables(t), creneaux: m.CRENEAUX.map(c => c.nom), dechets: m.DECHETS, volumes: m.VOLUMES, problemes: m.PROBLEMES,
    rappel: p.reglages.rappel, joursInclus: p.reglages.jours, commandes,
  };
  if (d.prix || d.finances) r.tarifs = p.reglages;
  const { suspendu } = db.un('SELECT suspendu FROM prestataires WHERE id=?', u.prestataire);
  if (suspendu) r.suspendu = u.client || !(d.equipe || d.commandes) ? true : suspendu;
  if (u.client) { r.moi.nomClient = db.un('SELECT nom FROM clients WHERE id=?', u.client).nom; return r; }
  const occupees = new Map(p.commandes.filter(m.occupe).map(c => [c.benne, c.statut]));
  // Le chauffeur a besoin des numéros pour vérifier un scan sans réseau.
  if (d.parc || d.camions >= 2 || d.commandes || d.bascule >= 2) r.bennes = p.bennes.map(b => ({ num: b.num, vol: b.vol, etat: occupees.get(b.id) ?? (b.etat === 'controle' ? 'controle' : 'libre') }));
  // Un échange, une pose et un enlèvement au même endroit, compte pour un seul arrêt.
  if (d.camions) {
    const jour = m.jourDe(t), T = db.tous('SELECT id, poseLe, enleveLe, echangeDe FROM commandes WHERE prestataire=? AND (poseLe>? OR enleveLe>?)', u.prestataire, t - 2 * 864e5, t - 2 * 864e5), le = x => x && m.jourDe(x) === jour;
    const enleves = new Set(T.filter(c => le(c.enleveLe)).map(c => c.id));
    r.arretsFaits = enleves.size + T.filter(c => le(c.poseLe) && !enleves.has(c.echangeDe)).length;
  }
  if (d.commandes || d.finances || d.equipe) r.clients = db.tous('SELECT id, nom FROM clients WHERE prestataire=? ORDER BY nom COLLATE NOCASE', u.prestataire);
  if (d.commandes) r.sms = db.tous('SELECT s.id, s.texte, s.vers, s.statut, s.cree, c.ref FROM sms s JOIN commandes c ON c.id=s.commande WHERE s.prestataire=? ORDER BY s.id DESC LIMIT 50', u.prestataire);
  if (d.bascule >= 2) r.basculeBranchee = !!db.un('SELECT 1 FROM bascules WHERE prestataire=?', u.prestataire);
  if (d.matiere) { r.stock = stock(db, u.prestataire); r.sorties = db.tous('SELECT * FROM sorties WHERE prestataire=? ORDER BY id DESC LIMIT 200', u.prestataire); }
  if (d.equipe) {
    r.documents = dossier(db, u.prestataire, t); r.typesDocuments = m.DOCUMENTS;
    r.equipe = db.tous('SELECT id, nom, email, client, profils, mdp IS NOT NULL AS pret FROM utilisateurs WHERE prestataire=? AND actif=1 ORDER BY nom COLLATE NOCASE', u.prestataire).map(x => ({ ...x, profils: JSON.parse(x.profils) }));
    r.profils = PROFILS; r.profilsClient = PROFILS_CLIENT;
  }
  return r;
}

/** Dernier dépôt de chaque document, et s'il y en a un de valide aujourd'hui. */
function dossier(db, prestataire, t) {
  const L = db.tous('SELECT id, type, nom, expire, statut, motif, le FROM documents WHERE prestataire=? ORDER BY le DESC, rowid DESC', prestataire), jour = m.jourDe(t);
  return Object.fromEntries(Object.keys(m.DOCUMENTS).map(k => {
    const D = L.filter(x => x.type === k), valable = D.filter(x => x.statut === 'valide' && x.expire >= jour).sort((a, b) => b.expire.localeCompare(a.expire))[0];
    return [k, { dernier: D[0] ?? null, jusque: valable?.expire ?? null }];
  }));
}
export const taux = db => Number(db.un("SELECT valeur FROM plateforme WHERE cle='commission'")?.valeur ?? 8);

/** La plateforme suit l'activité des entreprises, sans les contacts ni les adresses des chantiers. */
function etatPlateforme(db, u, t) {
  const limite = t - 30 * 864e5, prestataires = db.tous('SELECT id, nom, suspendu, cree FROM prestataires ORDER BY nom COLLATE NOCASE').map(p => ({
    ...p, ...db.un(`SELECT count(*) AS commandes, coalesce(sum(statut IN ('attente','proposee')),0) AS aTraiter, coalesce(sum(statut IN ('posee','pleine')),0) AS surChantier,
      coalesce(sum(statut='terminee'),0) AS terminees, min(CASE WHEN statut='attente' THEN cree END) AS plusVieille,
      coalesce(sum(CASE WHEN statut='terminee' AND peseLe>=? THEN prix+location+surpoids+tri+prixPrioEnl END),0) AS ht30 FROM commandes WHERE prestataire=?`, limite, p.id),
    bennes: db.un("SELECT count(*) AS n FROM bennes WHERE prestataire=? AND etat<>'retiree'", p.id).n, documents: dossier(db, p.id, t),
  }));
  return {
    moi: { id: u.id, nom: u.nom, plateforme: true, client: false, droits: droitsDe(u), entreprise: 'Plateforme' }, commandes: [], dechets: m.DECHETS, jour: m.jourDe(t),
    typesDocuments: m.DOCUMENTS, prestataires, commission: taux(db),
    journal: db.tous(`SELECT j.quoi, j.detail, j.par, j.recu, p.nom FROM journal j JOIN prestataires p ON p.id=j.prestataire
      WHERE j.quoi IN ('Entreprise suspendue','Suspension levée','Document validé','Document refusé','Document consulté') ORDER BY j.id DESC LIMIT 100`),
  };
}

/** Dates possibles. Le client apprend si une benne est disponible, jamais combien. */
export function calendrier(db, u, { vol, sol }, t = Date.now()) {
  const d = droitsDe(u);
  if (u.plateforme || (!u.client && !d.commandes && d.camions < 2)) throw new Refus('Tu n’as pas le droit de voir ce planning.', 403);
  const p = planning(db, u.prestataire);
  return m.joursReservables(t).map(jour => {
    const creneaux = m.CRENEAUX.map((_, i) => i).filter(creneau => !m.empechement(p, { jour, creneau, prio: false, sol }, t));
    const o = { jour, creneaux, prio: creneaux.length > 0 && !m.empechement(p, { jour, creneau: creneaux[0], prio: true, sol }, t) };
    if (vol) o.benne = m.disponibles(p, vol, jour, t) > 0;
    return o;
  });
}
