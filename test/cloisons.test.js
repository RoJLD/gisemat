// Personne ne lit ni ne change ce qui est de l'autre côté d'une cloison : une autre entreprise, un autre client du même loueur, une autre activité de la même entreprise.
// Les actions, les adresses et les profils viennent de l'appli : ce qu'on y ajoute est essayé ici sans rien écrire, ou le test demande ce qui lui manque.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lance, demande, demain, sirenTest, MDP } from './outils.js';
import { ROLES } from '../src/droits.js';
import { Refus } from '../src/refus.js';
import { DOCUMENTS, SUJETS } from '../src/metier.js';
import { MEMBRES } from '../src/comptes.js';

let A, GENS, MONDES, CIBLES;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
/** Le nom de tout ce qui est privé porte la marque de sa cloison, par exemple « Zloueur1Z ». */
const marque = (cloison, n) => `Z${cloison}${n}Z`;
/** Qui d'autre peut lire dans chaque cloison : le loueur travaille pour ses clients. */
const LIT = { loueur: [], client: ['loueur'], voisin: ['loueur'], recyclerie: [], chantier: [] };
/** Qui d'autre peut y changer quelque chose. Un client agit sur ses commandes, donc sur le planning de son loueur. */
const CHANGE = { loueur: ['client', 'voisin'], client: ['loueur'], voisin: ['loueur'], recyclerie: [], chantier: [] };

/** Une entreprise qui tient toutes les activités, une personne pour chaque profil, et deux clients. */
async function monde(n) {
  const patron = await A.entreprise(`Entreprise ${n}`), org = A.db.un("SELECT organisation FROM utilisateurs ORDER BY cree DESC, rowid DESC").organisation, gens = {};
  const ok = async r => { const x = await r; assert.equal(x.code, 200, JSON.stringify(x)); return x; };
  const invite = async (cloison, profil, client) => {
    const email = `${cloison}-${profil}-${n}@exemple.fr`, { lien } = await ok(patron.agit('inviter', { nom: `${profil} ${marque(cloison, n)}`, email, profils: [profil], client })), v = A.visiteur();
    await ok(v.post('/api/lien/utiliser', { jeton: lien.split('/').at(-1), mdp: MDP }));
    const { id } = A.db.un('SELECT id FROM utilisateurs WHERE email=?', email);
    GENS.push({ v, id, role: client ? 'chantier' : cloison, cloison, n, qui: `${cloison} ${n}, ${profil}` });
    return gens[`${cloison} ${profil}`] = { v, id };
  };
  for (const role of Object.keys(ROLES)) {
    if (role !== 'loueur') await ok(patron.agit('ajouterRole', { role }));
    await ok(patron.post('/api/role', { role }));
    for (const profil of Object.keys(ROLES[role].profils)) await invite(role, profil);
  }
  await ok(patron.post('/api/role', { role: 'loueur' }));
  const m = marque('loueur', n), agit = async (...a) => ok(patron.agit(...a));
  await agit('regler', { camions: 20, suivi: 1 }); await agit('placerDepot', { adresse: `1 rue ${m}` });
  await agit('ajouterBennes', { num: `M${n}-101`, vol: 8, nb: 20 });
  const camion = (await agit('ajouterCamion', { nom: 'Camion ' + m, plaque: 'AA' })).id, exutoire = (await agit('enregistrerExutoire', { nom: 'Site ' + m, adresse: '2 rue du Test', traitements: { bois: { code: 'R3' } } })).id;
  await agit('choisirCamion', { camion });
  const clients = {}, commandes = { client: [], voisin: [] }; let benne = 100;
  for (const cloison of ['client', 'voisin']) {
    const c = marque(cloison, n), id = clients[cloison] = (await agit('ajouterClient', { nom: 'BTP ' + c })).id;
    for (const profil of Object.keys(ROLES.chantier.profils)) await invite(cloison, profil, id);
    // Une commande à chaque étape, pour que chaque action en trouve une qu'elle pourrait changer.
    const chef = gens[cloison + ' chef'].v;
    for (const etape of ['attente', 'proposee', 'acceptee', 'posee', 'pleine', 'enlevee', 'terminee']) {
      const { ref } = await ok(chef.agit('commander', demande({ adresse: `3 rue ${c}`, contactNom: c, ...(etape === 'attente' || etape === 'proposee' ? { sol: 'rue' } : {}) }))), cmd = A.db.un('SELECT id FROM commandes WHERE ref=?', ref).id, num = `M${n}-${++benne}`;
      commandes[cloison].push(cmd);
      if (etape === 'proposee') await agit('proposer', { id: cmd, jour: demain(2), creneau: 1 });
      if (['posee', 'pleine', 'enlevee', 'terminee'].includes(etape)) await agit('poser', { id: cmd, num, signature: { nom: c, traits: [[1, 1, 2, 2, 3, 3, 4, 4, 5, 5]] } });
      if (['pleine', 'enlevee', 'terminee'].includes(etape)) await ok(chef.agit('demanderEnlevement', { id: cmd, jour: demain(), creneau: 1 }));
      if (['enlevee', 'terminee'].includes(etape)) await agit('enlever', { id: cmd, num });
      if (etape === 'terminee' || (etape === 'enlevee' && cloison === 'voisin')) await agit('peserPlein', { id: cmd, kg: 14000 });
      if (etape === 'terminee') await agit('peserVide', { id: cmd, kg: 11000, constate: 'bois', bonEtat: true });
      if (etape === 'posee') A.db.ajoute('signalements', { benne: A.db.un('SELECT benne FROM commandes WHERE id=?', cmd).benne, commande: cmd, nom: c, note: c, le: Date.now() });
    }
    assert.equal((await patron.brut('POST', `/api/photo?id=${randomUUID()}&commande=${commandes[cloison][3]}&moment=Pose&le=${Date.now()}`, JPEG)).code, 200);
  }
  assert.equal((await patron.brut('POST', `/api/document?type=${Object.keys(DOCUMENTS)[0]}&nom=${m}&expire=2099-01-01`, Buffer.from('%PDF-1.4'))).code, 200);
  await agit('poserTraceur', { num: `M${n}-101`, ref: 'T' + n });
  // Une demande au support par cloison.
  for (const [cloison, profil] of Object.entries({ loueur: 'chauffeur', recyclerie: 'acheteur', chantier: 'chef', client: 'chef', voisin: 'chef' })) await ok(gens[`${cloison} ${profil}`].v.agit('ouvrirTicket', { sujet: SUJETS[0], texte: marque(cloison, n) }));
  return { n, org, patron, clients, commandes, camion, exutoire };
}

/** Les numéros de tout ce qui appartient à une cloison. */
function numeros({ n, org, clients, commandes, camion, exutoire }, cloison) {
  const gens = GENS.filter(g => g.n === n && g.cloison === cloison).map(g => g.id), tous = (sql, ...p) => A.db.tous(sql, ...p).map(x => x.id);
  const tickets = tous(`SELECT id FROM tickets WHERE auteur IN (${gens.map(() => '?')})`, ...gens);
  if (cloison === 'loueur') return [...gens, ...tickets, camion, exutoire, ...tous('SELECT id FROM documents WHERE prestataire=?', org), ...tous('SELECT id FROM bennes WHERE prestataire=? ORDER BY num LIMIT 6', org)];
  if (cloison in clients) return [...gens, ...tickets, clients[cloison], ...tous('SELECT organisation AS id FROM clients WHERE id=?', clients[cloison]), ...commandes[cloison], ...tous('SELECT id FROM photos WHERE commande=?', commandes[cloison][3])];
  return [...gens, ...tickets];
}
const permis = (table, g, n, cloison) => g.n === n && (g.cloison === cloison || table[cloison].includes(g.cloison));

before(async () => { A = await lance(); GENS = []; MONDES = [await monde(1), await monde(2)];
  // Dans l'autre entreprise, deux cloisons suffisent : les autres se ressemblent.
  CIBLES = [...Object.keys(LIT).map(c => [MONDES[0], c]), [MONDES[1], 'loueur'], [MONDES[1], 'client']];
  await (await A.operateur()).agit('ouvrirMarche', { ouvert: true }); });
after(() => A.ferme());



const AN = new Date().getFullYear(), par = (cle, ids) => ids.map(id => `${cle}=${id}`);
/** Chaque adresse qui se lit, et ce qu'on lui demande. ids : les numéros visés. */
const LECTURES = {
  '/api/etat': () => [''], '/api/mes-trajets': () => [''], '/api/achat': () => [''], '/api/bascule': () => [''], '/api/cibles': () => [''], '/api/sante': () => [''], '/api/prospects': () => [''], '/api/facturation': () => ['mois=' + AN + '-01'],
  '/api/historique': () => ['commandes', 'chantiers', 'bennes', 'camions', 'traceurs'].map(type => `type=${type}&n=100`), '/api/marche': () => ['vue=offre', 'vue=recherche', 'vue=miens'], '/api/pistes': () => ['', 'vue=suivies'], '/api/ventes': () => ['', 'vue=suivies'],
  '/api/registre': () => ['entrants', 'sortants'].map(type => `type=${type}&periode=${AN}`),
  '/api/bilan': ids => par(`periode=${AN}&client`, ids), '/api/calendrier': ids => [...par('commande', ids), ...par('loueur', ids)], '/api/signature': ids => par('moment=Pose&commande', ids),
  '/api/fiche': (ids, { n }) => [...par('type=commande&id', ids), ...par('type=client&id', ids), ...par('type=camion&id', ids), `type=benne&id=M${n}-101`, `type=chantier&id=3 rue ${marque('client', n)}`, `type=chantier&id=3 rue ${marque('voisin', n)}`, `type=traceur&id=T${n}`], '/api/document': ids => par('id', ids), '/api/photo': ids => par('id', ids), '/api/photo-lot': ids => par('id', ids),
};
/** Personne ici n'a de quoi les lire : la première est à la plateforme, la seconde demande une annonce avec photo. */
const SANS_LECTEUR = ['/api/prospects', '/api/photo-lot'];

test('personne ne lit de l’autre côté d’une cloison', async () => {
  assert.deepEqual(A.routes.filter(r => r.startsWith('GET ')).map(r => r.slice(4)).sort(), Object.keys(LECTURES).sort(), 'Une adresse qui se lit manque dans LECTURES.');
  const aQui = new Map(MONDES.flatMap(mo => Object.keys(LIT).flatMap(c => numeros(mo, c).map(id => [id, [c, mo.n]])))), fuites = new Set(), lues = new Set(), vues = new Set();
  for (const g of GENS.filter(g => g.n === 1)) for (const [chemin, demandes] of Object.entries(LECTURES)) for (const q of new Set(CIBLES.flatMap(([mo, c]) => demandes(numeros(mo, c), mo)))) {
    const { code, octets } = await g.v.brut('GET', chemin + '?' + q), texte = String(octets);
    if (code !== 200) continue;
    lues.add(chemin);
    const trouve = [...[...texte.matchAll(/Z([a-z]+)(\d)Z/g)].map(([, c, n]) => [c, Number(n)]), ...[...texte.matchAll(/[0-9a-f-]{36}/g)].map(([id]) => aQui.get(id)).filter(Boolean)];
    // Une photo ou un document ne porte pas de marque : c'est le numéro demandé qui compte.
    if ((['/api/photo', '/api/document'].includes(chemin) || q.startsWith('commande=')) && aQui.has(q.split('=').at(-1))) trouve.push(aQui.get(q.split('=').at(-1)));
    for (const [c, n] of trouve) { vues.add(c + n); if (!permis(LIT, g, n, c)) fuites.add(`${g.qui} lit « ${c} ${n} » par ${chemin}`); }
  }
  assert.deepEqual([...fuites], []);
  // Le test ne prouve rien si personne ne lit rien.
  assert.deepEqual(Object.keys(LECTURES).filter(c => !lues.has(c)), SANS_LECTEUR);
  assert.deepEqual([...vues].sort(), Object.keys(LIT).map(c => c + 1).sort());
});

/** Une valeur valable pour chaque chose qu'une action peut demander, sauf les numéros visés. */
const DONNEES = () => ({
  jour: demain(3), creneau: 1, prio: false, sol: 'prive', dechet: 'bois', constate: 'bois', vol: 8, adresse: '9 rue du Test, 69000 Lyon', contactNom: 'Sam', contactTel: '0600000000', source: 'Téléphone', fileMax: null, remplacer: false, ok: true, motif: 'Essai', note: 'Essai',
  numVide: null, jourPose: null, nb: 1, kg: 100, plein: 14000, vide: 11000, bonEtat: true, bascule: false, ticket: 'T', type: 'Accès impossible', receptionne: 'Sam', signature: undefined, sansSignature: true, ou: undefined, facture: false, traitements: {}, vers: 'Un acheteur', siret: '', recepisse: '', traitement: 'R13',
  nom: 'Nouveau nom', email: 'nouveau@exemple.fr', profils: undefined, chauffeur: null, role: 'loueur', code: 'ABCDE-FGHJK', siren: sirenTest(), contact: '01 00 00 00 00', facturation: { email: 'essai@exemple.fr' }, tarifs: { v8: 123 }, raison: 'Raison', tva: '', plaque: 'ZZ', lieu: '38200 Vienne', prix: 100, tonnes: 1, prixSup: 1, ref: 'T9', zone: '69200 Vénissieux', pour: null, sujet: SUJETS[0], texte: 'Essai', objet: 'matiere', sens: 'recherche', regime: 'dechet', portee: 'tous', ville: '69200 Vénissieux', tel: '', etat: 'bon', annee: null, nombre: 1, systeme: 'bras', km: null,
  v8: 200, v10: 200, v15: 200, v20: 200, v30: 200, gravats: 80, melange: 80, bois: 80, metaux: 80, platre: 80, cartons: 80, rayon: 50, types: ['demolition'], statut: 'contacter', url: '', essai: false, location: 0, hypotheses: {}, exercices: [], par: 'camion', depuis: '2099-01', mois: '2099-01', taux: 1, ouvert: true,
});
/** Les clés qui désignent quelque chose : chaque numéro visé y passe, un par un. */
const VISE = ['id', 'client', 'commande', 'loueur', 'signalement', 'passage'];
/** Les actions que personne ne peut réussir dans ces deux mondes. Leur cloison est à vérifier ailleurs. */
const SANS_TEMOIN = {
  plateforme: ['suspendre', 'reactiver', 'traiterDocument', 'fixerCommissionConfreres', 'fixerAbonnement', 'choisirGrille', 'choisirTarif', 'convenirPrix', 'abonner', 'arreterAbonnement', 'preparerMois', 'codeIdentite', 'refuserIdentite', 'suivreProspect', 'refusProspect', 'leverRefusProspect', 'ouvrirMarche'],
  confreres: ['relierConfrere', 'confier', 'reprendre', 'prendre', 'rendre'], annonces: ['retirerLot', 'reserverLot', 'libererLot', 'conclureLot'],
  donneesAbsentes: ['noterCible', 'effacerCible', 'suivrePiste', 'refusPiste', 'leverRefus', 'suivreVente', 'effacerVente', 'deciderPassage', 'benneEnPlace', 'attendre', 'demarrerSuivi', 'reprendreLien'],
  codeOuFichier: ['relierClient', 'prouverIdentite', 'importer', 'ajouterRole', 'regler'],
};
/** Toutes les lignes de la base qui portent un de ces numéros. org : aussi ce qui est au loueur de cette entreprise. */
function lignes(ids, org) {
  const vus = new Set(ids), T = A.db.tous("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('operations','journal','sessions')").map(t => t.name);
  return JSON.stringify(T.flatMap(t => A.db.tous(`SELECT * FROM ${t}`).filter(l => Object.values(l).some(v => vus.has(v)) || (org && [l.prestataire, l.loueur].includes(org)) || (org && t === 'organisations' && l.id === org)).map(l => [t, l])));
}
const ANNULE = Symbol('annule');

/** Fait l'action pour de vrai, donne la main à apres, puis remet la base comme avant. Rend le refus, ou null si l'action est passée. */
function essaie(u, type, donnees, apres) {
  const vrai = A.db.transaction;
  A.db.transaction = f => vrai(() => { apres(f()); throw ANNULE; });
  try { A.agit(u, { op: randomUUID(), type, donnees }); } catch (e) { if (e === ANNULE) return null; if (e instanceof Refus) return e; throw e; } finally { A.db.transaction = vrai; }
}
test('personne ne change rien de l’autre côté d’une cloison', () => {
  const compte = ({ id, role }) => ({ ...A.db.un(`SELECT u.*, o.gerant FROM ${MEMBRES} u JOIN organisations o ON o.id=u.organisation WHERE u.id=? AND u.role=?`, id, role), id });
  const inconnues = new Set(), passages = new Set(), temoins = new Map(A.agit.types.map(t => [t, 0])), base = DONNEES();
  for (const g of GENS.filter(g => g.n === 1)) {
    const c = compte(g), u = { ...c, profils: JSON.parse(c.profils), roles: [{ role: c.role, profils: JSON.parse(c.profils) }] };
    for (const [mo, cloison] of CIBLES) {
      const ids = numeros(mo, cloison), prive = !permis(CHANGE, g, mo.n, cloison), org = cloison === 'loueur' && mo.org, avant = prive && lignes(ids, org);
      for (const type of A.agit.types) for (const id of ids) {
        const donnees = new Proxy({}, { get(_, k) {
          if (VISE.includes(k)) return id; if (k === 'ids') return [id]; if (k === 'num') return `M${mo.n}-${type === 'enlever' ? 105 : 120}`; if (['camion', 'exutoire'].includes(k)) return mo[k]; if (k === 'profils') return [Object.keys(ROLES[u.role].profils)[0]];
          if (!Object.hasOwn(base, k)) inconnues.add(`${type} demande « ${String(k)} »`); return base[k]; } });
        essaie(u, type, donnees, r => { temoins.set(type, temoins.get(type) + 1); if (prive && lignes(ids, org) !== avant) passages.add(`${g.qui} change « ${cloison} ${mo.n} » par ${type}`); });
      }
    }
  }
  assert.deepEqual([...inconnues], [], 'Une action demande une chose qui manque dans DONNEES.');
  assert.deepEqual([...passages], []);
  // Une action que personne ne réussit ici n'est pas vraiment essayée : elle est dans SANS_TEMOIN, ou il lui faut de quoi réussir.
  assert.deepEqual([...temoins].filter(([, n]) => !n).map(([t]) => t).sort(), Object.values(SANS_TEMOIN).flat().sort());
});
