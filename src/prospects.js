import { findCompanies } from './kit/prospects.js';
import { situe } from './lieux.js';
import { accord, noteOpposition, opposee } from './oppositions.js';
import { Refus } from './refus.js';

// Les loueurs à qui proposer l'appli. Seule la plateforme les voit. L'appli classe, elle ne contacte personne.
export const REGIONS = {
  ara: ['Auvergne-Rhône-Alpes', '01 03 07 15 26 38 42 43 63 69 73 74'], bfc: ['Bourgogne-Franche-Comté', '21 25 39 58 70 71 89 90'], bre: ['Bretagne', '22 29 35 56'],
  cvl: ['Centre-Val de Loire', '18 28 36 37 41 45'], cor: ['Corse', '20'], ges: ['Grand Est', '08 10 51 52 54 55 57 67 68 88'], hdf: ['Hauts-de-France', '02 59 60 62 80'],
  idf: ['Île-de-France', '75 77 78 91 92 93 94 95'], nor: ['Normandie', '14 27 50 61 76'], naq: ['Nouvelle-Aquitaine', '16 17 19 23 24 33 40 47 64 79 86 87'],
  occ: ['Occitanie', '09 11 12 30 31 32 34 46 48 65 66 81 82'], pdl: ['Pays de la Loire', '44 49 53 72 85'], pac: ['Provence-Alpes-Côte d’Azur', '04 05 06 13 83 84'], om: ['Outre-mer', '97 98'],
};
const VUES = ['contacter', 'contactees', 'ecartees'];

/** Chaque règle vérifiée donne des points et une raison, montrée telle quelle. f : ce que les listes publiques et le site disent de l'entreprise. */
export function rangLoueur(f) {
  const R = [
    f.bennes && [30, 'son site propose des bennes à louer'],
    f.parc >= 50 && [10, `son site annonce environ ${f.parc} bennes`],
    f.camions >= 10 && f.camions <= 40 ? [25, `il a jusqu’à ${f.camions} camions`] : f.camions >= 5 ? [15, `il a jusqu’à ${f.camions} camions`] : !f.camions && f.annonces >= 10 && [25, `il annonce plus de ${f.annonces} camions`],
    f.pme && (f.mere ? [10, 'c’est une PME'] : [20, 'c’est une PME, sans société dirigeante connue']),
    f.bascule && [15, 'son site mentionne un pont-bascule'],
    f.lu && !f.outil && !f.logiciel && [15, 'aucun outil en ligne vu sur son site'],
    f.tri && [10, 'il trie ou traite aussi des déchets'],
  ].filter(Boolean);
  // Ce qui rend un accord moins probable, montré à part.
  const N = [f.logiciel && [-40, `il utilise déjà ${f.logiciel}`], f.groupe && [-30, 'son site le rattache à un groupe']].filter(Boolean);
  return { points: [...R, ...N].reduce((n, r) => n + r[0], 0), raisons: R.map(r => r[1]), freins: N.map(r => r[1]) };
}

export function prospects(db, u, { vue, region, n } = {}) {
  if (!u.plateforme) throw new Refus('Tu n’as pas le droit de voir cette liste.', 403);
  const v = VUES.includes(vue) ? vue : VUES[0], r = region === 'france' || Object.hasOwn(REGIONS, region ?? '') ? region : 'ara', max = Math.min(500, Math.max(30, Number(n) || 30));
  const deps = r === 'france' ? null : REGIONS[r][1].split(' ');
  const tous = db.tous('SELECT p.*, o.oppose FROM prospects p LEFT JOIN oppositions o ON o.siren=p.siren').filter(p => !deps || deps.includes(p.cp.slice(0, 2)))
    .map(({ faits, oppose, ...p }) => { const f = JSON.parse(faits); return { ...p, accord: accord(oppose), registre: f.registre ?? null, tel: f.tel ?? null, email: f.email ?? null, site: f.site ?? null, lu: !!f.lu, ...rangLoueur(f) }; });
  const de = statut => tous.filter(p => p.statut === statut), recents = L => L.sort((a, b) => b.le - a.le);
  const L = { contacter: de('contacter').sort((a, b) => b.points - a.points || a.nom.localeCompare(b.nom, 'fr')), contactees: recents(de('contactee')), ecartees: recents(de('sans_interet')) };
  const refus = db.tous('SELECT siren, nom, le FROM prospectsRefus ORDER BY le DESC');
  return {
    vue: v, region: r, regions: Object.entries(REGIONS).map(([k, x]) => [k, x[0]]), maj: db.un('SELECT max(maj) AS maj FROM prospects').maj,
    nombres: { contacter: L.contacter.length, contactees: L.contactees.length, ecartees: L.ecartees.length + refus.length },
    prospects: L[v].slice(0, max), reste: Math.max(0, L[v].length - max), refus: v === 'ecartees' ? refus : [], registre: tous.reduce((d, p) => (p.registre > d ? p.registre : d), ''),
  };
}

/** Un fichier CSV avec une ligne de titres, séparé par des virgules. */
function lignes(texte) {
  const T = [[]]; let c = '', cite = false;
  const s = texte.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const x = s[i];
    if (cite) { if (x !== '"') c += x; else if (s[i + 1] === '"') { c += x; i++; } else cite = false; } else if (x === '"') cite = true;
    else if (x === ',' || x === '\n') { T.at(-1).push(c); c = ''; if (x === '\n') T.push([]); } else c += x;
  }
  T.at(-1).push(c);
  const [titres, ...L] = T;
  return L.filter(l => l.length === titres.length).map(l => Object.fromEntries(titres.map((k, i) => [k.trim(), /^non mentionné/.test(l[i]) ? '' : l[i].trim()])));
}

/** Ce qu'on garde d'une ligne : des faits sur l'entreprise, jamais une personne ni un numéro de mobile. */
function faits(x) {
  const camions = Number(x.camions_max || x.camions_max_registre), annonces = Number(x.camions_selon_le_site?.match(/^plus de (\d+)$/)?.[1]), groupe = x.groupe && !/famil|indépendant/i.test(x.groupe), parc = /centaine/.test(x.nombre_de_bennes ?? '') ? 100 : Number(x.nombre_de_bennes?.match(/\d+/)?.[0]), tel = (x.telephone ?? '').replace(/[ .]/g, ''), url = x.pages_lues?.split(' ; ')[0] ?? '';
  const f = {
    camions: camions || null, annonces: annonces || null, pme: x.categorie_insee ? x.categorie_insee === 'PME' : null, mere: 'dirigeant_societe' in x ? !!x.dirigeant_societe : null,
    lu: x.lecture === 'site lu' || null, bennes: x.loue_des_bennes ? x.loue_des_bennes === 'oui' : null, parc: parc || null, outil: x.lecture === 'site lu' ? !!x.outil_en_ligne && !/^(devis par )?formulaire$/.test(x.outil_en_ligne) : null,
    groupe: groupe || null, bascule: x.pont_bascule === 'oui' || null, logiciel: x.logiciel || null, registre: /^\d{4}-\d{2}-\d{2}$/.test(x.date_registre ?? '') ? x.date_registre : null,
    tri: x.tri_ou_decheterie || /tri|déchèterie|recyclage|transit/i.test(x.installations_ademe ?? '') ? true : null,
    tel: /^0[1-589]\d{8}$/.test(tel) ? tel.replace(/(\d\d)(?=\d)/g, '$1 ') : null, email: /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(x.email_generique ?? '') ? x.email_generique : null, site: /^https?:\/\//.test(url) ? url : null,
  };
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== null));
}

/** Ajoute ou complète des loueurs. Plusieurs listes se complètent par SIREN. Le suivi reste, et une entreprise qui a refusé ne revient pas. */
export function chargeProspects(db, texte, t = Date.now()) {
  const L = lignes(texte);
  if (!L.length || !('siren' in L[0]) || !('nom' in L[0])) throw new Refus('Ce fichier n’est pas une liste d’entreprises avec les colonnes « siren » et « nom ».');
  return charge(db, L, t);
}
function charge(db, L, t) {
  const bilan = { charges: 0, refuses: 0, opposees: 0, ignores: 0 };
  db.transaction(() => {
    // Sans nouvelle depuis 3 ans, on ne garde pas une entreprise.
    db.fait('DELETE FROM prospects WHERE maj<?1 AND coalesce(le, 0)<?1', t - 3 * 365 * 864e5);
    for (const x of L) {
      if (!/^\d{9}$/.test(x.siren) || !x.nom) { bilan.ignores++; continue; }
      if (db.un('SELECT 1 FROM prospectsRefus WHERE siren=?', x.siren)) { bilan.refuses++; continue; }
      if (opposee(db, x.siren) && !db.un("SELECT 1 FROM prospects WHERE siren=? AND statut<>'contacter'", x.siren)) { bilan.opposees++; continue; }
      const deja = db.un('SELECT cp, faits FROM prospects WHERE siren=?', x.siren), cp = /^\d{5}$/.test(x.cp ?? '') ? x.cp : '';
      if (!deja && !cp) { bilan.ignores++; continue; }
      const f = JSON.stringify({ ...(deja && JSON.parse(deja.faits)), ...faits(x) });
      if (deja && !cp) db.fait('UPDATE prospects SET faits=?, maj=? WHERE siren=?', f, t, x.siren);
      else db.fait('INSERT INTO prospects (siren, nom, cp, ville, faits, maj) VALUES (?,?,?,?,?,?) ON CONFLICT (siren) DO UPDATE SET nom=excluded.nom, cp=excluded.cp, ville=excluded.ville, faits=excluded.faits, maj=excluded.maj', x.siren, x.nom, cp, situe(`${cp} ${x.ville ?? ''}`)?.ville ?? x.ville ?? '', f, t);
      bilan.charges++;
    }
  });
  return bilan;
}

// Collecte et récupération de déchets. Les tailles de l'Insee vont ici de 1 à 199 salariés : ni coquille vide, ni grand groupe.
const LOUEURS = { id: 'loueurs', naf: ['38.11Z', '38.32Z'], sizes: ['01', '02', '03', '11', '12', '21', '22'] };
/** L'annuaire ne connaît pas les départements « 20 » et « 97 » des codes postaux. */
const DEPARTEMENTS = { 20: ['2A', '2B'], 97: ['971', '972', '973', '974', '976'], 98: [] };

/** Cherche des loueurs dans l'annuaire public, région par région, et les ajoute à la liste. Ne contacte personne. */
export async function chercheLoueurs(db, regions, { directory, t = Date.now() } = {}) {
  const inconnue = regions.find(r => !Object.hasOwn(REGIONS, r));
  if (!regions.length || inconnue !== undefined) throw new Refus(`Choisis une ou plusieurs régions : ${Object.keys(REGIONS).join(', ')}.`);
  const areas = regions.map(r => ({ name: r, departments: REGIONS[r][1].split(' ').flatMap(d => DEPARTEMENTS[d] ?? [d]) }));
  const r = await findCompanies({ areas, profiles: [LOUEURS], max: Infinity }, { directory, refused: db.tous('SELECT siren FROM prospectsRefus').map(x => x.siren) });
  // On ne note le refus du démarchage que des entreprises que l'appli connaît déjà : les autres n'ont pas à y entrer.
  const connues = new Set(db.tous('SELECT siren FROM prospects UNION SELECT siren FROM chantiers').map(x => x.siren));
  for (const siren of r.left.objecting) if (connues.has(siren)) noteOpposition(db, siren, true, t);
  for (const c of r.companies) noteOpposition(db, c.siren, c.consent === null ? null : false, t);
  // Une entreprise déjà dans la liste garde son adresse : l'annuaire peut répondre avec un autre de ses sites.
  const L = r.companies.map(c => ({ siren: c.siren, nom: c.name, cp: db.un('SELECT 1 FROM prospects WHERE siren=?', c.siren) ? '' : c.postcode, ville: c.city, categorie_insee: c.category ?? '', dirigeant_societe: c.ledByCompany ? 'oui' : '' }));
  return { ...charge(db, L, t), trouvees: r.found, ecartees: r.left.objecting.length, coupees: r.cut.map(x => x.area) };
}
