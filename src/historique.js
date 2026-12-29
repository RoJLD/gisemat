import { droitsDe } from './droits.js';
import { COMMANDE, vueDe, executant } from './visible.js';
import { distance, lieu, norme } from './lieux.js';
import { montre, confrere } from './etat.js';
import { Refus } from './refus.js';
import { SIGNATURES } from './signatures.js';
import { voitClients } from './clients.js';
import { lues } from './corrections.js';
import * as m from './metier.js';

const JOUR = 864e5;
const introuvable = quoi => new Refus(`${quoi} est introuvable.`, 404);

/**
 * Ce qu'une personne peut ouvrir dans l'historique. Le reste est refusé par le serveur, pas seulement caché.
 * trajets : le chemin d'un camion est aussi celui de son chauffeur, donc le patron et le responsable camions seulement.
 */
export function acces(u, d = droitsDe(u)) {
  if (u.role === 'chantier') return { commandes: true, chantiers: true };
  if (u.role !== 'loueur') return {};
  const camions = d.camions >= 3, parc = d.parc >= 2, bureau = d.commandes >= 2, compta = d.finances >= 1, bascule = d.bascule >= 2;
  const tout = d.commandes >= 1 || d.parc >= 1 || compta;
  return {
    commandes: tout || d.bascule >= 1, chantiers: tout, bennes: camions || parc || bureau || compta || bascule, camions, trajets: camions, traceurs: parc || camions,
    entretien: camions || parc || bascule, lieux: camions || parc || bureau, noms: camions || parc || bureau, clients: d.commandes >= 1 || compta || d.equipe >= 1,
  };
}
export const onglets = u => ['commandes', 'chantiers', 'bennes', 'camions', 'traceurs'].filter(k => acces(u)[k]);

const mienne = u => (u.role === 'chantier' ? 'k.organisation=?1' : '(c.prestataire=?1 OR c.confieA=?1)');
/** Une commande telle que cette personne la voit, ou null. */
function montree(db, u, d, c, t) {
  const v = vueDe(u, c, d);
  if (!v) return null;
  const recue = u.role === 'loueur' && c.confieA === u.organisation, un = x => new Map([[c.id, x]]);
  const details = { db, problemes: un(db.tous('SELECT * FROM problemes WHERE commande=? AND regle=0 ORDER BY id', c.id)), signatures: un(db.tous(`SELECT s.moment, s.nom, s.le ${SIGNATURES} AND s.commande=? ORDER BY s.le`, c.id)), photos: un(db.tous('SELECT id, moment, le FROM photos WHERE commande=? ORDER BY le', c.id)) };
  const { client, ...o } = montre(c, v, details, recue ? { ...d, prix: 0 } : d, t);
  if (v.suivi && !recue && acces(u, d).clients) o.nomClient = db.un('SELECT nom FROM clients WHERE id=?', c.client).nom;
  if (recue) o.recue = db.un('SELECT nom FROM organisations WHERE id=?', c.prestataire).nom;
  if (u.role === 'chantier') Object.assign(o, { nomLoueur: db.un('SELECT nom FROM organisations WHERE id=?', c.prestataire).nom }, confrere(db, c));
  if (c.closLe && c.closLe < m.archivesAvant(t)) o.archive = true;
  return o;
}

const DATE = "strftime('%d/%m/%Y', c.jour)";
/** Les commandes trouvées, la plus récente d'abord. Chaque mot cherché doit apparaître. Le nom du client ne sert que pour ceux qui le voient. */
function* cherche(db, u, d, q) {
  const nom = u.role !== 'chantier' && acces(u, d).clients ? "|| ' ' || CASE WHEN c.prestataire=?1 THEN k.nom ELSE '' END" : '', mots = norme(q).split(' ').filter(Boolean).slice(0, 8);
  const ou = mots.map((_, i) => `AND instr(norme(c.ref || ' ' || c.adresse || ' ' || coalesce(b.num,'') || ' ' || ${DATE} ${nom}), ?${i + 2})`).join(' ');
  for (const c of db.tous(`${COMMANDE} WHERE ${mienne(u)} ${ou} ORDER BY c.cree DESC`, u.organisation, ...mots)) { const v = vueDe(u, c, d); if (v) yield [c, v]; }
}

const LISTES = {
  commandes(db, u, d, q, n, t) {
    const L = [...cherche(db, u, d, q)], vues = L.map(([c]) => c);
    // Le poids se lit sur une commande terminée. Une benne encore dehors n'en a pas.
    return { total: L.length, kg: vues.reduce((s, c) => s + (c.statut === 'terminee' ? c.net ?? 0 : 0), 0), lignes: vues.slice(0, n).map(c => montree(db, u, d, c, t)) };
  },
  chantiers(db, u, d, q, n) {
    const G = new Map();
    for (const [c, v] of cherche(db, u, d, q)) {
      if (!v.suivi) continue;
      const g = G.get(norme(c.adresse)) ?? { adresse: c.adresse, commandes: 0, bennes: new Set(), kg: 0, problemes: 0, depuis: c.jour, jusque: c.jour };
      g.commandes++; if (c.num) g.bennes.add(c.num); if (c.statut === 'terminee') g.kg += c.net ?? 0;
      g.problemes += db.un('SELECT count(*) AS n FROM problemes WHERE commande=?', c.id).n;
      if (c.jour < g.depuis) g.depuis = c.jour; if (c.jour > g.jusque) g.jusque = c.jour;
      G.set(norme(c.adresse), g);
    }
    const L = [...G.values()].sort((a, b) => b.jusque.localeCompare(a.jusque));
    return { total: L.length, lignes: L.slice(0, n).map(g => ({ ...g, bennes: g.bennes.size })) };
  },
  bennes(db, u, d, q, n) {
    const L = db.tous(`SELECT b.num, b.vol, b.etat, (SELECT count(*) FROM commandes c WHERE c.benne=b.id) AS sejours, (SELECT max(le) FROM passages p WHERE p.benne=b.id) AS vue,
      EXISTS (SELECT 1 FROM commandes c WHERE c.benne=b.id AND c.statut IN ('posee','pleine','enlevee')) AS sortie FROM bennes b WHERE b.prestataire=? AND instr(norme(b.num), ?)`, u.organisation, norme(q));
    return page(L.sort((a, b) => (a.etat === 'retiree') - (b.etat === 'retiree') || a.num.localeCompare(b.num, 'fr', { numeric: true })), n);
  },
  camions(db, u, d, q, n) {
    return page(db.tous(`SELECT k.id, k.nom, k.plaque, k.etat, (SELECT count(*) FROM passages p WHERE p.camion=k.id) AS arrets, (SELECT max(le) FROM passages p WHERE p.camion=k.id) AS vu
      FROM camions k WHERE k.loueur=? AND instr(norme(k.nom || ' ' || k.plaque), ?) ORDER BY k.etat='retire', k.nom COLLATE NOCASE`, u.organisation, norme(q)), n);
  },
  traceurs(db, u, d, q, n) {
    const L = db.tous('SELECT x.ref, b.num, x.depuis, x.vu, x.pile FROM traceurs x JOIN bennes b ON b.id=x.benne WHERE x.loueur=? AND instr(norme(x.ref || \' \' || b.num), ?) ORDER BY b.num', u.organisation, norme(q));
    const poses = db.tous("SELECT b.num, j.detail FROM journal j JOIN bennes b ON b.id=j.objet WHERE j.organisation=? AND j.quoi='Traceur posé' ORDER BY j.id", u.organisation);
    return page(L.map(x => ({ ...x, avant: [...new Set(poses.filter(p => p.num !== x.num && p.detail === `${p.num}, ${x.ref}`).map(p => p.num))] })), n);
  },
};
const page = (L, n) => ({ total: L.length, lignes: L.slice(0, n) });

/** Les étapes d'une commande, sans prix. Les noms ne sortent pas de l'entreprise qui a fait le travail. */
const ETAPES = ['Reprise du tableur', 'Commande acceptée', 'Commande acceptée automatiquement', 'Autre date proposée', 'Date changée', 'Camion en route', 'Enlèvement demandé', 'Commande refusée', 'Commande annulée', 'Benne signalée pleine', 'Signalement écarté', 'Passage à vide', 'Passage à vide facturé', 'Passage à vide non facturé', 'Pose sans signature', 'Enlèvement sans signature'];
const INTERNES = ['Proposée aux confrères', 'Plus proposée aux confrères', 'Rendue au confrère', 'Problème réglé'], PESEES = ['Vidage à l’exutoire', 'Bon corrigé'];
function etapes(db, u, d, c, v) {
  const a = acces(u, d), chezMoi = u.role === 'loueur' && executant(c) === u.organisation;
  // Le confrère voit la commande à partir du moment où il l'a prise.
  const prise = c.confieA === u.organisation ? db.un("SELECT max(le) AS le FROM journal WHERE commande=? AND quoi='Prise à un confrère'", c.id).le ?? 0 : 0;
  const par = nom => (chezMoi && a.noms && nom ? { par: nom } : {}), L = [];
  if (v.suivi) {
    if (!prise) L.push({ le: c.cree, quoi: 'Commande passée' }); else L.push({ le: prise, quoi: 'Prise à un confrère' });
    if (c.poseLe) L.push({ le: c.poseLe, quoi: 'Benne posée', ...par(c.posePar), ...(c.receptionne ? { detail: 'Reçue par ' + c.receptionne } : {}) });
    if (c.enleveLe) L.push({ le: c.enleveLe, quoi: 'Benne enlevée', ...par(c.enlevePar) });
    for (const p of db.tous('SELECT type, note, par, le FROM problemes WHERE commande=?', c.id)) L.push({ le: p.le, quoi: 'Problème : ' + p.type, detail: p.note, ...par(p.par) });
  }
  if (v.pesee && c.peseLe) L.push({ le: c.peseLe, quoi: 'Benne pesée', detail: `${c.net} kg net`, ...par(c.pesePar) });
  const recue = u.role === 'loueur' && c.confieA === u.organisation, K = lues(db, c.id, v, d.prix && !recue).filter(k => k.le >= prise);
  for (const { organisation, par: nom, ...k } of K) L.push({ ...k, ...(organisation === u.organisation ? par(nom) : {}) });
  const quoi = [...(v.suivi ? ETAPES : []), ...(v.pesee ? PESEES : []), ...(v.suivi && u.role === 'loueur' && !prise ? INTERNES : [])];
  for (const j of db.tous('SELECT quoi, par, organisation, le, recu FROM journal WHERE commande=? ORDER BY id', c.id)) if (quoi.includes(j.quoi) && j.le >= prise && !(j.quoi === 'Bon corrigé' && K.some(k => k.le === j.recu))) L.push({ le: j.le, quoi: j.quoi, ...(j.organisation === u.organisation ? par(j.par) : {}) });
  return L.sort((x, y) => x.le - y.le);
}

const PROCHE = 0.15;
/** Où la benne a été pendant une commande. Les positions reçues au même endroit ne font qu'une ligne. */
function lieuxDe(db, c) {
  const L = [];
  // Seulement les positions reçues entre la pose et l'enlèvement : le transport est le trajet d'un chauffeur.
  for (const p of db.tous("SELECT lat, lon, source, le FROM positions WHERE objet='benne' AND ref=? AND commande=? AND le>=? AND le<=? ORDER BY le", c.benne, c.id, c.poseLe ?? 0, c.enleveLe ?? Number.MAX_SAFE_INTEGER)) {
    const d = L.at(-1);
    if (d && distance(d, p) < PROCHE) d.au = p.le; else L.push({ lat: p.lat, lon: p.lon, source: p.source, du: p.le, au: p.le });
  }
  if (L.length || !c.poseLe) return L;
  const a = lieu(db, c.adresse);
  return a ? [{ lat: a.lat, lon: a.lon, source: a.source, du: c.poseLe, au: c.enleveLe ?? null }] : [];
}

const FICHES = {
  /** Qui a changé la fiche d'un client, et quelle était l'ancienne valeur. Les prix ne se lisent qu'avec le droit aux prix. */
  client(db, u, d, id) {
    if (!voitClients(u)) throw new Refus('Tu n’as pas le droit de voir cette fiche.', 403);
    if (!db.un('SELECT 1 FROM clients WHERE id=? AND prestataire=?', id, u.organisation)) throw introuvable('Ce client');
    const quoi = ['Client renommé', 'Fiche client changée', 'Relation terminée', 'Relation reprise', ...(d.prix ? ['Prix négociés changés'] : [])];
    return { type: 'client', id, changements: db.tous('SELECT quoi, detail, par, le FROM journal WHERE objet=? AND organisation=? ORDER BY le DESC, id DESC LIMIT 100', id, u.organisation).filter(j => quoi.includes(j.quoi)) };
  },
  commande(db, u, d, id, t) {
    const c = db.un(COMMANDE + ' WHERE c.id=?', id), o = c && montree(db, u, d, c, t);
    if (!o) throw introuvable('Cette commande');
    const v = vueDe(u, c, d), lieux = v.suivi && (u.role === 'chantier' || acces(u, d).lieux);
    // La fiche complète d'une benne reste chez son propriétaire.
    return { type: 'commande', commande: o, etapes: etapes(db, u, d, c, v), ...(lieux ? { lieux: lieuxDe(db, c) } : {}), ...(c.num && u.role === 'loueur' && executant(c) === u.organisation && acces(u, d).bennes ? { benne: c.num } : {}) };
  },
  benne(db, u, d, num, t) {
    const a = acces(u, d);
    if (!a.bennes) throw new Refus('Tu n’as pas le droit de voir cette fiche.', 403);
    const b = db.un('SELECT * FROM bennes WHERE prestataire=? AND num=?', u.organisation, num);
    if (!b) throw introuvable('Cette benne');
    const L = db.tous(`${COMMANDE} WHERE c.benne=? ORDER BY c.poseLe DESC`, b.id), sejours = L.flatMap(c => { const o = montree(db, u, d, c, t); return o ? [{ ...o, ...(a.lieux && vueDe(u, c, d).suivi ? { lieux: lieuxDe(db, c) } : {}) }] : []; });
    const quoi = [...(a.entretien ? ['Benne à contrôler', 'Benne contrôlée', 'Entretien'] : []), ...(a.lieux ? ['Traceur posé', 'Traceur retiré', 'Nouvel emplacement accepté', 'Pose annulée', 'Benne retirée'] : [])];
    const evenements = db.tous('SELECT quoi, detail, par, le FROM journal WHERE objet=? AND organisation=? ORDER BY le DESC, id DESC', b.id, u.organisation).filter(j => quoi.includes(j.quoi))
      .map(j => ({ le: j.le, quoi: j.quoi, detail: j.quoi === 'Entretien' ? j.detail : j.quoi === 'Traceur posé' ? j.detail.slice(b.num.length + 2) : '', ...(a.noms ? { par: j.par } : {}) }));
    // Une benne immobile au dépôt n'a pas de trajet : on garde les jours où elle s'est déplacée.
    const J = new Map();
    if (a.trajets) for (const p of db.tous("SELECT lat, lon, le FROM positions WHERE objet='benne' AND ref=? AND commande IS NULL AND le>=? ORDER BY le DESC", b.id, t - 60 * JOUR)) { const j = m.jourDe(p.le), x = J.get(j) ?? { p, loin: false }; x.loin ||= distance(x.p, p) > 0.3; J.set(j, x); }
    const jours = [...J].filter(([, x]) => x.loin).map(([j]) => j);
    return { type: 'benne', benne: { num: b.num, vol: b.vol, retiree: b.etat === 'retiree', cree: b.cree }, sejours, evenements, ...(a.trajets ? { transports: jours } : {}), entretien: d.parc >= 2 || d.bascule >= 2 };
  },
  camion(db, u, d, id, t) {
    if (!acces(u, d).camions) throw new Refus('Tu n’as pas le droit de voir cette fiche.', 403);
    const k = db.un('SELECT * FROM camions WHERE id=? AND loueur=?', id, u.organisation);
    if (!k) throw introuvable('Ce camion');
    const J = new Map(), jour = le => { const j = m.jourDe(le); if (!J.has(j)) J.set(j, { jour: j, arrets: [], trajets: [] }); return J.get(j); };
    for (const p of db.tous('SELECT p.type, p.le, p.par, p.commande, c.adresse, b.num FROM passages p JOIN commandes c ON c.id=p.commande JOIN bennes b ON b.id=p.benne WHERE p.camion=? ORDER BY p.le', k.id)) jour(p.le).arrets.push(p);
    for (const s of db.tous("SELECT s.id, s.debut, u.nom FROM suivis s JOIN utilisateurs u ON u.id=s.utilisateur WHERE s.camion=? AND s.debut>=? AND EXISTS (SELECT 1 FROM positions p WHERE p.objet='suivi' AND p.ref=s.id) ORDER BY s.debut", k.id, t - 60 * JOUR)) jour(s.debut).trajets.push({ id: s.id, debut: s.debut, par: s.nom });
    const evenements = db.tous('SELECT quoi, detail, par, le FROM journal WHERE objet=? AND organisation=? ORDER BY le DESC, id DESC', k.id, u.organisation).map(j => ({ ...j, detail: j.quoi === 'Entretien' ? j.detail : '' }));
    return { type: 'camion', camion: { id: k.id, nom: k.nom, plaque: k.plaque, retire: k.etat === 'retire' }, jours: [...J.values()].sort((a, b) => b.jour.localeCompare(a.jour)), evenements };
  },
};

const allege = P => { const pas = Math.ceil(P.length / 1500); return pas > 1 ? P.filter((_, i) => i % pas === 0 || i === P.length - 1) : P; };
const debutDe = j => Date.parse(j + 'T00:00:00Z') - 3 * 36e5;

export function creeHistorique(db) {
  const note = (loueur, chauffeur, u, jour, t) => db.ajoute('consultations', { loueur, chauffeur, par: u.nom, jour, le: t });
  const arrets = (ou, ...v) => db.tous(`SELECT p.type, p.le, c.adresse, b.num FROM passages p JOIN commandes c ON c.id=p.commande JOIN bennes b ON b.id=p.benne WHERE ${ou} ORDER BY p.le`, ...v);
  return {
    liste(u, { type, q = '', n = 30 }, t = Date.now()) {
      if (!Object.hasOwn(LISTES, type) || !acces(u)[type]) throw new Refus('Tu n’as pas le droit de voir cet historique.', 403);
      return { type, q: String(q).slice(0, 100), ...LISTES[type](db, u, droitsDe(u), String(q).slice(0, 100), Math.min(500, Math.max(1, Math.round(n) || 30)), t) };
    },
    fiche(u, { type, id }, t = Date.now()) {
      if (!Object.hasOwn(FICHES, type) || !['chantier', 'loueur'].includes(u.role)) throw new Refus('Tu n’as pas le droit de voir cette fiche.', 403);
      return FICHES[type](db, u, droitsDe(u), String(id), t);
    },
    /** Le chemin détaillé d'une tournée. Le chauffeur ouvre le sien. Toute autre ouverture est notée, et il peut la voir. */
    trajet(u, { suivi }, t = Date.now()) {
      const s = db.un('SELECT s.*, u.nom, k.nom AS vehicule FROM suivis s JOIN utilisateurs u ON u.id=s.utilisateur LEFT JOIN camions k ON k.id=s.camion WHERE s.id=?', String(suivi));
      const sien = s?.utilisateur === u.id;
      if (!s || u.role !== 'loueur' || s.loueur !== u.organisation || !(sien || acces(u).trajets) || s.debut < t - 60 * JOUR) throw introuvable('Ce trajet');
      const points = allege(db.tous("SELECT lat, lon, le FROM positions WHERE objet='suivi' AND ref=? ORDER BY le", s.id));
      if (!sien) note(s.loueur, s.utilisateur, u, m.jourDe(s.debut), t);
      return { titre: s.vehicule ?? 'Camion', par: s.nom, jour: m.jourDe(s.debut), points, arrets: arrets('p.utilisateur=? AND p.le>=? AND p.le<=?', s.utilisateur, s.debut, s.fin ?? t) };
    },
    /** Le chemin d'une benne hors chantier, un jour donné. Il montre aussi celui du chauffeur qui la portait. */
    transport(u, { benne, jour }, t = Date.now()) {
      const b = u.role === 'loueur' && acces(u).trajets && /^\d{4}-\d\d-\d\d$/.test(jour) && db.un('SELECT id, num FROM bennes WHERE prestataire=? AND num=?', u.organisation, String(benne));
      if (!b) throw introuvable('Ce trajet');
      const du = debutDe(jour), dans = x => m.jourDe(x.le) === jour;
      const points = allege(db.tous("SELECT lat, lon, le FROM positions WHERE objet='benne' AND ref=? AND commande IS NULL AND le>=? AND le<? AND le>=? ORDER BY le", b.id, du, du + 30 * 36e5, t - 60 * JOUR).filter(dans));
      const P = db.tous('SELECT utilisateur, le FROM passages WHERE benne=? AND le>=? AND le<?', b.id, du, du + 30 * 36e5).filter(dans);
      if (points.length) for (const id of new Set(P.map(p => p.utilisateur))) if (id && id !== u.id) note(u.organisation, id, u, jour, t);
      return { titre: b.num, jour, points, arrets: arrets('p.benne=? AND p.le>=? AND p.le<?', b.id, du, du + 30 * 36e5).filter(dans) };
    },
    /** Ce que le chauffeur voit de lui-même : ses trajets gardés, et qui les a ouverts. */
    mesTrajets(u, t = Date.now()) {
      if (u.role !== 'loueur' || droitsDe(u).camions < 2) throw new Refus('Tu n’as pas de tournée.', 403);
      return {
        trajets: db.tous("SELECT s.id, s.debut, s.fin, k.nom AS vehicule FROM suivis s LEFT JOIN camions k ON k.id=s.camion WHERE s.utilisateur=? AND s.debut>=? AND EXISTS (SELECT 1 FROM positions p WHERE p.objet='suivi' AND p.ref=s.id) ORDER BY s.debut DESC", u.id, t - 60 * JOUR),
        consultations: db.tous('SELECT par, jour, le FROM consultations WHERE chauffeur=? ORDER BY le DESC LIMIT 200', u.id),
      };
    },
  };
}
