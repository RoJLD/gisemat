import { randomUUID } from 'node:crypto';
import { droitsDe } from './droits.js';
import { Refus } from './refus.js';

// Une exploitation que le loueur songe à racheter. La fiche vient de registres publics, les chiffres du vendeur sont tapés ou importés.
// Rien ici n'est visible d'une autre organisation, ni de la plateforme.
const MAX = 50, TEXTE = 300;
export const suitCibles = u => u.role === 'loueur' && droitsDe(u).finances >= 3;
const verifie = u => { if (!suitCibles(u)) throw new Refus('Tu n’as pas le droit de voir les rachats.', 403); };

const EFFECTIFS = { NN: null, '00': '0', '01': '1 à 2', '02': '3 à 5', '03': '6 à 9', 11: '10 à 19', 12: '20 à 49', 21: '50 à 99', 22: '100 à 199', 31: '200 à 249', 32: '250 à 499', 41: '500 à 999', 42: '1 000 à 1 999', 51: '2 000 à 4 999', 52: '5 000 à 9 999', 53: '10 000 et plus' };
const PETITS = ['00', '01', '02', '03', '11', '12'];
const txt = v => (typeof v === 'string' ? v.trim().slice(0, TEXTE) : typeof v === 'number' ? String(v) : ''), nombre = v => { const n = v === null || v === '' || v === undefined ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const date = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null), lien = v => (/^https:\/\/www\.georisques\.gouv\.fr\//.test(v ?? '') ? v : null);

/** Clé de contrôle d'un SIREN, pour refuser une faute de frappe avant d'interroger les registres. */
export function sirenValide(s) {
  return /^\d{9}$/.test(s) && [...s].reduce((t, c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); return t + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;
}

/** Une panne d'un registre ne cache pas les autres : la fiche dit lequel n'a pas répondu. */
export function creeRegistres({ actif = false, requete = fetch } = {}) {
  const json = async (url, params) => {
    const r = await requete(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(12e3), headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`${new URL(url).host} : ${r.status}`);
    return r.json();
  };
  return async function fiche(siren, t = Date.now()) {
    if (!actif) throw new Refus('La recherche dans les registres publics est coupée sur ce serveur.', 503);
    let e;
    try { e = (await json('https://recherche-entreprises.api.gouv.fr/search', { q: siren, per_page: '1' })).results?.find(x => x.siren === siren); } catch (x) { console.error('Registres', x.message); throw new Refus('L’annuaire des entreprises ne répond pas. Recommence dans un instant.', 502); }
    if (!e) throw new Refus('Aucune entreprise trouvée avec ce SIREN.', 404);
    // Une entreprise individuelle porte le nom d'une personne : on n'en garde pas de fiche.
    if (e.complements?.est_entrepreneur_individuel || (e.statut_diffusion ?? 'O') !== 'O') throw new Refus('C’est une entreprise individuelle ou protégée. L’appli ne garde pas de fiche sur une personne.', 409);
    const s = e.siege ?? {}, lat = nombre(s.latitude), lon = nombre(s.longitude), manques = [];
    const tente = async (nom, f) => { try { return await f(); } catch (x) { console.error('Registres', nom, x.message); manques.push(nom); return null; } };
    const point = JSON.stringify({ type: 'Point', coordinates: [lon, lat] }), situe = lat !== null && lon !== null;
    const mot = txt(e.nom_raison_sociale).split(/[^\p{L}\d]+/u).sort((a, b) => b.length - a.length)[0] ?? '';
    const G = 'https://www.georisques.gouv.fr/api/v1/installations_classees';
    const [comptes, sites, parcelle, zones] = await Promise.all([
      tente('comptes publiés', async () => comptesDe((await json('https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/ratios_inpi_bce/records', { where: `siren="${siren}"`, order_by: 'date_cloture_exercice desc', limit: '20' })).results ?? [])),
      // Le registre ne cherche pas par SIREN : on lit la commune du siège et les noms proches, puis on trie sur le SIRET.
      tente('installations classées', async () => sitesDe(siren, (await Promise.all([s.commune && json(G, { code_insee: s.commune, page_size: '200' }), mot.length >= 4 && json(G, { raisonSociale: mot, page_size: '100' })].filter(Boolean))).flatMap(j => j.data ?? []))),
      situe ? tente('cadastre', async () => { const p = (await json('https://apicarto.ign.fr/api/cadastre/parcelle', { geom: point })).features?.[0]?.properties; return p ? { ref: `${txt(p.section)} ${txt(p.numero)}`, m2: nombre(p.contenance) } : null; }) : null,
      situe ? tente('zonage d’urbanisme', async () => [...new Map(((await json('https://apicarto.ign.fr/api/gpu/zone-urba', { geom: point })).features ?? []).map(f => [f.properties?.libelle, { libelle: txt(f.properties?.libelle), long: txt(f.properties?.libelong), type: txt(f.properties?.typezone) }])).values()].slice(0, 5)) : null,
    ]);
    return {
      le: t, siren, nom: txt(e.nom_raison_sociale || e.nom_complet), active: e.etat_administratif === 'A', activite: txt(e.activite_principale), creation: date(e.date_creation),
      effectif: EFFECTIFS[e.tranche_effectif_salarie] ?? null, petite: PETITS.includes(e.tranche_effectif_salarie), etablissements: nombre(e.nombre_etablissements_ouverts),
      siege: { adresse: txt(s.adresse), lat, lon }, comptes: comptes ?? [], sites: sites ?? [], parcelle, zones: zones ?? [], manques,
    };
  };
}

/** Une ligne par clôture, la plus récente d'abord. Un montant confidentiel est rendu à zéro par la source : on l'écrit null. */
export function comptesDe(L) {
  const M = new Map();
  for (const x of L) {
    const cloture = date(x.date_cloture_exercice), cache = x.confidentiality !== 'Public';
    // Les comptes consolidés (K) mélangent plusieurs sociétés
    if (!cloture || x.type_bilan === 'K' || M.has(cloture)) continue;
    const lit = v => { const n = nombre(v); return cache && !n ? null : n; };
    M.set(cloture, { cloture, ca: lit(x.chiffre_d_affaires), ebe: lit(x.ebe), marge: lit(x.marge_brute), resultat: lit(x.resultat_net), cache });
  }
  return [...M.values()].sort((a, b) => b.cloture.localeCompare(a.cloture)).slice(0, 5);
}

export function sitesDe(siren, L) {
  const M = new Map();
  for (const x of L) {
    if (!String(x.siret ?? '').startsWith(siren) || M.has(x.codeAIOT) || M.size >= 30) continue;
    const I = (x.inspections ?? []).filter(i => date(i.dateInspection)).sort((a, b) => b.dateInspection.localeCompare(a.dateInspection));
    M.set(x.codeAIOT, {
      nom: txt(x.raisonSociale), commune: txt(x.commune), regime: txt(x.regime), etat: txt(x.etatActivite), seveso: txt(x.statutSeveso),
      rubriques: (x.rubriques ?? []).slice(0, 30).map(r => ({ numero: txt(r.numeroRubrique), alinea: txt(r.alinea), nature: txt(r.nature), regime: txt(r.regimeAutoriseAlinea), quantite: nombre(r.quantiteTotale), unite: txt(r.unite) })),
      inspections: I.length, derniere: I[0] ? { le: date(I[0].dateInspection), url: lien(I.find(i => i.fichierInspection)?.fichierInspection?.urlFichier), leRapport: date(I.find(i => i.fichierInspection)?.dateInspection) } : null,
    });
  }
  return [...M.values()];
}

const AIDA = 'https://aida.ineris.fr/inspection-icpe/principes-reglementaires/changement-dexploitant';
/** Ce qui peut bloquer ou retarder la vente. grave : à régler avant de parler du prix. Chaque point dit d'où il vient. */
export function points(f, t = Date.now()) {
  const P = [], dit = (grave, titre, detail, url) => P.push({ grave, titre, detail, ...(url ? { url } : {}) });
  if (!f.active) dit(true, 'Entreprise fermée au registre', 'Vérifie qui détient encore le site et le matériel.');
  const enMarche = f.sites.filter(s => !/fin d.exploitation/i.test(s.etat)), R = enMarche.flatMap(s => s.rubriques);
  // 2760-3 : déchets inertes, sans accord préalable
  if (R.some(r => r.numero === '2760' && !r.alinea.startsWith('3')) || enMarche.some(s => /seuil haut/i.test(s.seveso))) dit(true, 'Accord préalable du préfet', 'Un centre d’enfouissement ou un site à haut risque ne change d’exploitant qu’avec son accord et des garanties financières. Compte plusieurs mois.', AIDA);
  else if (enMarche.some(s => s.regime === 'Autorisation')) dit(false, 'Changement à déclarer au préfet', 'Le site est soumis à autorisation. Le nouvel exploitant le déclare dans les 3 mois qui suivent la reprise.', AIDA);
  if (enMarche.some(s => /Enregistrement|D[ée]claration/.test(s.regime))) dit(false, 'Changement à déclarer au préfet', 'Le site est soumis à enregistrement ou à déclaration. Le nouvel exploitant le déclare dans le mois qui suit la reprise.', AIDA);
  for (const s of f.sites.filter(s => !enMarche.includes(s))) dit(true, `Site en fin d’exploitation à ${s.commune}`, 'Demande qui doit le remettre en état, et la preuve que c’est fait.');
  if (!f.sites.length && !f.manques.includes('installations classées')) dit(true, 'Aucune installation classée trouvée à son nom', 'Le registre peut l’avoir sous un autre nom. Si le site trie ou stocke des déchets, demande son arrêté ou son récépissé.');
  if (f.zones.some(z => /^(N|A)/.test(z.type))) dit(true, 'Siège en zone naturelle ou agricole', 'Un agrandissement risque d’être refusé. Demande un certificat d’urbanisme.');
  const C = f.comptes.filter(c => c.ebe !== null), E = C.map(c => c.ebe), haut = Math.max(...E);
  if (f.comptes.length && !C.length) dit(false, 'Résultats confidentiels', 'Demande les trois dernières liasses fiscales au vendeur.');
  if (!f.comptes.length && !f.manques.includes('comptes publiés')) dit(false, 'Aucun compte publié', 'Demande les trois dernières liasses fiscales au vendeur.');
  if (C.length && C[0].ebe <= 0) dit(true, 'L’exploitation perdait de l’argent au dernier compte publié', 'Cherche pourquoi avant de compter sur un redressement.');
  else if (C.length > 1 && haut > 0 && haut - Math.min(...E) > haut / 2) dit(true, 'Résultat très variable d’une année à l’autre', 'Ne te fie pas à la meilleure année. Demande la part due au cours des matières.');
  if (f.comptes[0] && t - Date.parse(f.comptes[0].cloture) > 730 * 864e5) dit(false, 'Comptes de plus de deux ans', 'Demande une situation récente.');
  if (f.petite) dit(false, 'Salariés à informer avant la vente', 'Dans une entreprise de moins de 50 salariés, ils doivent être prévenus pour pouvoir faire une offre. Fais confirmer le délai par l’avocat.');
  return P.sort((a, b) => b.grave - a.grave);
}

const montre = (c, t) => { const f = JSON.parse(c.fiche); return { id: c.id, siren: c.siren, nom: c.nom, cree: c.cree, fiche: f, points: points(f, t), prive: JSON.parse(c.prive) }; };
export function cibles(db, u, t = Date.now()) {
  verifie(u);
  return { cibles: db.tous('SELECT * FROM cibles WHERE loueur=? ORDER BY cree DESC', u.organisation).map(c => montre(c, t)) };
}

/** Ajoute l'exploitation, ou relit les registres si elle y est déjà. Les chiffres du vendeur ne sont pas touchés. */
export function garde(db, u, fiche, t = Date.now()) {
  verifie(u);
  return db.transaction(() => {
    const deja = db.un('SELECT id FROM cibles WHERE loueur=? AND siren=?', u.organisation, fiche.siren);
    if (deja) { db.change('cibles', deja.id, { nom: fiche.nom, fiche: JSON.stringify(fiche) }); return { id: deja.id }; }
    if (db.un('SELECT count(*) AS n FROM cibles WHERE loueur=?', u.organisation).n >= MAX) throw new Refus(`Tu suis déjà ${MAX} exploitations. Efface-en une d’abord.`, 409);
    const id = randomUUID();
    db.ajoute('cibles', { id, loueur: u.organisation, siren: fiche.siren, nom: fiche.nom, fiche: JSON.stringify(fiche), prive: '{}', cree: t });
    return { id };
  });
}
/** Un registre public est lent : une seule recherche à la fois par organisation. */
export function creeCibles(db, config) {
  const lis = creeRegistres(config), enCours = new Set();
  return {
    verifie,
    async cherche(u, { siren }, relit) {
      verifie(u);
      const s = String(siren ?? '').replace(/\s/g, ''), org = u.organisation;
      if (!sirenValide(s)) throw new Refus('Ce SIREN n’est pas valable. Il a 9 chiffres.');
      if (enCours.has(org)) throw new Refus('Une recherche est déjà en cours.', 429);
      enCours.add(org);
      try { const f = await lis(s); return garde(db, relit(), f); } finally { enCours.delete(org); }
    },
  };
}

// Ce que l'écran peut enregistrer, et rien d'autre
const CHAMPS = ['prix', 'ebe', 'marge', 'rotations', 'economie', 'autres', 'fusion', 'f-perte', 'f-atteint', 'f-duree', 'c-perte', 'c-atteint', 'c-duree', 'p-perte', 'p-atteint', 'p-duree'];
const ANNEE = ['ca', 'ebe', 'marge', 'clients', 'top3'];
export function litPrive(d) {
  const h = {}, lis = v => { const n = nombre(v); if (n === null || Math.abs(n) > 1e10) throw new Refus('Vérifie les chiffres de la simulation.'); return n; };
  for (const k of CHAMPS) if (d.hypotheses?.[k] !== undefined && d.hypotheses[k] !== null) h[k] = lis(d.hypotheses[k]);
  const L = Array.isArray(d.exercices) ? d.exercices.slice(0, 10) : [];
  const exercices = L.map(x => { const cloture = date(x?.cloture); if (!cloture) throw new Refus('La date de clôture d’un exercice est illisible.'); return { cloture, ...Object.fromEntries(ANNEE.map(k => [k, x[k] === null || x[k] === undefined ? null : lis(x[k])])) }; });
  return { hypotheses: h, exercices, note: txt(d.note).slice(0, 300) };
}
