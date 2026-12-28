import { champ, option, bouton } from './vues.js';
import { simule } from './calcul-achat.js';
import { choixAchat } from './rachat.js';

const nb = (n, d = 1) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d }), eur = n => nb(Math.round(n), 0) + '\u00a0€';
const s = (n, mot) => `${nb(n)}\u00a0${mot}${n >= 2 ? 's' : ''}`;
const duree = mois => { if (mois < 1) return 'moins d’un mois'; const m = Math.ceil(mois - 1e-9); return m < 24 ? m + '\u00a0mois' : `${nb(m / 12)}\u00a0ans`; };
/** Les champs : clé, nom, d'où vient la valeur de départ. entier : pas de demi-benne. */
const CHAMPS = {
  rotations: ['Rotations par mois, toutes tailles', M => M.rotations], rotationsVol: ['Rotations par mois, cette taille', (M, T) => T.rotations],
  bennes: ['Bennes de cette taille', (M, T) => T.bennes, 'entier'], rotBenne: ['Rotations par benne et par mois', (M, T) => T.rotBenne],
  camions: ['Camions avec chauffeur', M => M.camions, 'entier'], arretsJour: ['Arrêts par camion et par jour', M => M.arretsJour], arretsRot: ['Arrêts par rotation', M => M.arretsRot],
  prix: ['Prix moyen facturé, HT', (M, T) => T.prix],
  demande: ['Rotations en plus que tes clients prendraient, par mois', (M, T) => T.manquees], cout: ['Coût d’une rotation : traitement, carburant'],
  achatBennes: ['Bennes à acheter', null, 'entier'], prixBenne: ['Prix d’une benne, HT'],
  achatCamions: ['Camions à acheter', null, 'entier'], prixCamion: ['Prix d’un camion, HT'], fraisCamion: ['Frais d’un camion par mois, chauffeur compris'],
};
const taille = S => S.A.tailles.find(x => x.vol === S.F.achatVol) ?? S.A.tailles.find(x => x.bennes) ?? S.A.tailles[0];
const depart = (S, k) => { const v = CHAMPS[k][1]?.(S.A, taille(S)); return v === null || v === undefined ? '' : String(v).replace('.', ','); };
const lit = (S, k) => { const t = String(S.V['ac-' + k] ?? depart(S, k)).replace(/[\s\u00a0€]/g, '').replace(',', '.'), n = Number(t); return t === '' ? null : Number.isFinite(n) && n >= 0 && (CHAMPS[k][2] !== 'entier' || Number.isInteger(n)) ? n : NaN; };

/** Renvoie { erreur } ou { h, r }. On ne calcule rien avec un chiffre inventé : s'il en manque un, on le demande. */
export function calcule(S) {
  const h = Object.fromEntries(Object.keys(CHAMPS).map(k => [k, lit(S, k)]));
  const faux = Object.keys(CHAMPS).find(k => Number.isNaN(h[k]));
  if (faux) return { erreur: `Vérifie « ${CHAMPS[faux][0]} ».` };
  h.achatBennes ??= 0; h.achatCamions ??= 0;
  if (!h.achatBennes && !h.achatCamions) return { erreur: 'Indique combien de bennes ou de camions tu veux acheter.' };
  const utiles = Object.keys(CHAMPS).filter(k => !(k === 'prixBenne' && !h.achatBennes) && !(['prixCamion', 'fraisCamion'].includes(k) && !h.achatCamions));
  const manque = utiles.filter(k => h[k] === null);
  if (manque.length) return { erreur: `Il manque : ${manque.map(k => '« ' + CHAMPS[k][0] + ' »').join(', ')}.` };
  const nul = ['rotBenne', 'arretsJour', 'arretsRot'].find(k => !h[k]);
  if (nul) return { erreur: `« ${CHAMPS[nul][0]} » doit être plus grand que zéro.` };
  if (h.rotationsVol > h.rotations) return { erreur: 'Les rotations de cette taille dépassent celles de toutes les tailles.' };
  h.marge = h.prix - h.cout;
  if (h.marge <= 0) return { erreur: 'Une rotation coûte autant ou plus que son prix. Acheter ne ferait qu’augmenter la perte.' };
  return { h, r: simule(h) };
}

const NOMS = { bennes: o => s(o.bennes, 'benne'), camions: o => s(o.camions, 'camion'), deux: o => `${s(o.bennes, 'benne')} et ${s(o.camions, 'camion')}` };
export function resultatAchat(S) {
  const { erreur, h, r } = calcule(S);
  if (erreur) return `<p>${erreur}</p>`;
  const v = taille(S).vol, faut = [r.faut.bennes && `${s(r.faut.bennes, 'benne')} de ${v}\u00a0m³`, r.faut.camions && s(r.faut.camions, 'camion')].filter(Boolean).join(' et ');
  const frein = { demande: 'Tes moyens actuels suffisent pour cette demande. Il te faut des clients, pas du matériel.', bennes: 'Ce sont les bennes qui manquent en premier.', camions: 'Ce sont les camions qui manquent en premier.', deux: 'Bennes et camions sont pleins en même temps.' }[r.frein];
  const m = r.meilleure;
  return `<h2>${m ? `Le plus vite remboursé : ${NOMS[m.cle](m)}, en ${duree(m.mois)}` : 'Aucun de ces achats ne se rembourse'}</h2>
<p><strong>${frein}</strong>${r.deja > 0.05 && r.frein !== 'demande' ? ` Sans rien acheter, tu peux déjà faire ${s(r.deja, 'rotation')} de plus par mois.` : ''}${faut ? ` Pour servir toute la demande, il faudrait ${faut} de plus.` : ''}</p>
<div class="defile"><table><thead><tr><th>Achat</th><th>Prix HT</th><th>Rotations en plus par mois</th><th>Gain par mois</th><th>Remboursé en</th></tr></thead><tbody>${r.options.map(o => `<tr><td>${o === m ? `<strong>${NOMS[o.cle](o)}</strong>` : NOMS[o.cle](o)}</td><td>${eur(o.prix)}</td><td>${nb(o.rotations)}</td><td>${o.gain < 0 ? 'perte de ' + eur(-o.gain) : eur(o.gain)}</td><td>${o.mois === null ? 'jamais' : duree(o.mois)}</td></tr>`).join('')}</tbody></table></div>
<p class="discret">Marge retenue : ${eur(h.marge)} par rotation. Calcul avant impôt et sans intérêts d’emprunt, sur 21 jours ouvrés par mois.</p>`;
}

export function vueAchat(S) {
  const M = S.A;
  if (!M) return `<h1>Acheter</h1>${choixAchat(S)}<p>${S.horsLigne ? 'Il faut du réseau pour lire ton activité.' : 'Chargement…'}</p>`;
  const T = taille(S), c = (...K) => `<div class="champs">${K.map(k => champ(S, 'ac-' + k, CHAMPS[k][0], `inputmode="${CHAMPS[k][2] ? 'numeric' : 'decimal'}"`, depart(S, k))).join('')}</div>`;
  const inconnus = ['rotations', 'rotationsVol', 'rotBenne', 'prix'].some(k => depart(S, k) === '');
  return `<h1>Quel achat rapporte vraiment ?</h1>${choixAchat(S)}
<section class="pile"><h2>Taille des bennes</h2><div class="choix" role="group" aria-label="Taille des bennes">${M.tailles.map(x => option('achatVol', x.vol, x.vol + '\u00a0m³', s(x.bennes, 'benne'), x === T, false, 'achatVol')).join('')}</div></section>
<section class="pile"><h2>Ce que tu veux acheter</h2>${c('achatBennes', 'prixBenne', 'achatCamions', 'prixCamion', 'fraisCamion')}</section>
<section class="pile"><h2>Ce que tu pourrais en faire</h2>${c('demande', 'cout')}<p class="discret">Au départ, la demande compte les commandes que tu as refusées ou confiées à un confrère. Ajoute les clients perdus au téléphone.</p></section>
<section class="carte" id="ac-resultat" aria-live="polite">${resultatAchat(S)}</section>
<details id="det-achat" ${inconnus ? 'open' : ''}><summary>Ton activité actuelle</summary><div class="pile"><p class="discret">${M.assez ? `Calculé sur tes ${M.jours} derniers jours dans l’appli.` : 'L’appli n’a pas encore 14 jours d’activité.'}${inconnus ? ' Remplis ce qui est vide.' : ''} Corrige une valeur si elle ne reflète pas une période normale.</p>${c('rotations', 'rotationsVol', 'bennes', 'rotBenne', 'camions', 'arretsJour', 'arretsRot', 'prix')}<div>${bouton('achatRemettre', '', 'Remettre les valeurs de l’appli')}</div></div></details>
<p class="discret">Personne d’autre que ton entreprise ne voit ces chiffres. Ils ne sont pas enregistrés : ils s’effacent quand tu quittes l’appli.</p>`;
}
/** Ce qui dépend de la taille choisie, ou qui vient de l'appli. */
export const champsAchat = tout => ['rotationsVol', 'bennes', 'rotBenne', 'prix', 'demande', ...(tout ? ['rotations', 'camions', 'arretsJour', 'arretsRot'] : [])].map(k => 'ac-' + k);
