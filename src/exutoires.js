import { DECHETS } from './metier.js';
import { siretValide } from './clients.js';
import { texte } from './comptes.js';
import { Refus } from './refus.js';

// Les codes des annexes I (D, élimination) et II (R, valorisation) de la directive 2008/98/CE.
export const TRAITEMENTS = {
  R1: 'Valorisation énergétique', R2: 'Récupération des solvants', R3: 'Recyclage des matières organiques (bois, papier, carton)', R4: 'Recyclage des métaux', R5: 'Recyclage des matières inorganiques (gravats, plâtre)', R6: 'Régénération des acides ou des bases',
  R7: 'Récupération des produits captant les polluants', R8: 'Récupération des produits issus des catalyseurs', R9: 'Réemploi des huiles', R10: 'Épandage sur le sol', R11: 'Utilisation de résidus de R1 à R10', R12: 'Tri ou échange avant valorisation', R13: 'Stockage avant valorisation',
  D1: 'Dépôt sur ou dans le sol', D2: 'Traitement en milieu terrestre', D3: 'Injection en profondeur', D4: 'Lagunage', D5: 'Décharge spécialement aménagée', D6: 'Rejet en milieu aquatique', D7: 'Immersion', D8: 'Traitement biologique avant élimination',
  D9: 'Traitement physico-chimique avant élimination', D10: 'Incinération à terre', D11: 'Incinération en mer', D12: 'Stockage permanent', D13: 'Regroupement avant élimination', D14: 'Reconditionnement avant élimination', D15: 'Stockage avant élimination',
};
/** La hiérarchie de l'article L. 541-1 du code de l'environnement. */
export const FINALS = { reutilisation: 'Préparation en vue de la réutilisation', recyclage: 'Recyclage', valorisation: 'Autre valorisation, notamment énergétique', elimination: 'Élimination' };
/** Le traitement final que le code dit à lui seul. R12 et R13 ne le disent pas : il faut le demander au site. */
export const finalDe = code => (code?.startsWith('D') ? 'elimination' : code === 'R1' || code === 'R10' || code === 'R11' ? 'valorisation' : ['R12', 'R13', undefined, ''].includes(code) ? '' : 'recyclage');

export const exutoiresDe = (db, loueur) => db.tous("SELECT id, nom, siret, adresse, traitements FROM exutoires WHERE loueur=? AND etat='ok' ORDER BY nom COLLATE NOCASE", loueur).map(e => ({ ...e, traitements: JSON.parse(e.traitements) }));

/** La fiche d'un site, relue champ par champ. Un déchet sans code reste permis : le registre dira qu'il manque. */
export function litExutoire(d) {
  const siret = typeof d.siret === 'string' ? d.siret.replace(/[\s.]/g, '') : '', traitements = {};
  if (siret && !siretValide(siret)) throw new Refus('Ce SIRET n’est pas valable. Il a 14 chiffres.');
  for (const k of Object.keys(DECHETS)) {
    const x = d.traitements?.[k]; if (!x?.code) continue;
    if (!Object.hasOwn(TRAITEMENTS, x.code) || (x.final && !Object.hasOwn(FINALS, x.final))) throw new Refus(`Vérifie le traitement : ${DECHETS[k].toLowerCase()}.`);
    if (x.final && x.code.startsWith('D') !== (x.final === 'elimination')) throw new Refus(`${DECHETS[k]} : le code ${x.code} et le traitement final ne vont pas ensemble.`);
    traitements[k] = { code: x.code, final: x.final || finalDe(x.code) };
  }
  return { nom: texte(d.nom, 'le nom du site', 120), siret, adresse: texte(d.adresse, 'l’adresse du site'), traitements: JSON.stringify(traitements) };
}
/** Ce qu'on note sur le passage : le traitement prévu par ce site pour ce déchet, tel qu'il est aujourd'hui. */
export const traitementDe = (e, dechet) => { const x = JSON.parse(e.traitements)[dechet]; return { traitement: x?.code ?? null, traitementFinal: x?.final || null }; };
const lisible = t => Object.entries(JSON.parse(t)).map(([k, x]) => `${DECHETS[k]} ${x.code}${x.final ? ' (' + FINALS[x.final].toLowerCase() + ')' : ''}`).join(', ') || 'aucun';
export const changementsExutoire = (a, b) => [['nom', 'Nom'], ['siret', 'SIRET'], ['adresse', 'Adresse'], ['traitements', 'Traitements']].filter(([k]) => a[k] !== b[k]).map(([k, n]) => { const dit = v => (k === 'traitements' ? lisible(v) : v || 'vide'); return `${n} : ${dit(b[k])}, avant ${dit(a[k])}`; }).join('. ');
