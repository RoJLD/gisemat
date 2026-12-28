import { esc, champ, bouton, boite, fermer } from './vues.js';
import { compare } from './calcul-rachat.js';

const nb = (n, d = 0) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d }), eur = n => (n < 0 ? '−' : '') + nb(Math.abs(Math.round(n))) + '\u00a0€';
const jour = j => new Date(typeof j === 'number' ? j : j + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const duree = (m, max) => (m === null ? `plus de ${max / 12} ans` : m < 24 ? m + '\u00a0mois' : `${Math.floor(m / 12)}\u00a0ans${m % 12 ? ` et ${m % 12}\u00a0mois` : ''}`);
const lien = (u, t) => `<a class="ext" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
export const voitRachat = S => S.E.moi.droits.finances >= 3;
export const choixAchat = S => (voitRachat(S) ? `<div class="rang" role="group" aria-label="Que veux-tu acheter ?">${[['materiel', 'Bennes et camions'], ['rachat', 'Une exploitation'], ['ventes', 'Ventes à surveiller']].map(([k, t]) => `<button id="av-${k}" data-a="achatVue" data-v="${k}" aria-pressed="${k === (S.F.achatVue ?? 'materiel')}">${t}</button>`).join('')}</div>` : '');

/** Chiffres d'une année : ceux du vendeur remplacent ceux du registre à la même clôture. */
export function annees(c) {
  const M = new Map(c.fiche.comptes.map(x => [x.cloture, x]));
  for (const x of c.prive.exercices ?? []) M.set(x.cloture, { ...x, vendeur: true });
  return [...M.values()].sort((a, b) => b.cloture.localeCompare(a.cloture)).slice(0, 5);
}
const moyenne = (c, k) => { const L = annees(c).map(x => x[k]).filter(x => x !== null && x !== undefined).slice(0, 3); return L.length ? Math.round(L.reduce((a, b) => a + b, 0) / L.length) : null; };
const SCENARIOS = [['f', 'Favorable', 3, 100, 9], ['c', 'Central', 8, 75, 15], ['p', 'Prudent', 12, 50, 21]];
const CHAMPS = {
  prix: ['Prix demandé pour l’exploitation'], ebe: ['Résultat d’exploitation par an (EBE)', c => moyenne(c, 'ebe')], marge: ['Marge apportée par ses clients, par an', c => moyenne(c, 'marge')],
  rotations: ['Bennes que tu viderais chez lui, par mois', (c, S) => S.A?.rotations ?? null], economie: ['Économie sur chacune'], autres: ['Autres économies par an'], fusion: ['Coût de la fusion : travaux, logiciels, départs'],
  ...Object.fromEntries(SCENARIOS.flatMap(([k, , p, a, d]) => [[k + '-perte', ['Clients perdus, en %', () => p]], [k + '-atteint', ['Économies atteintes, en %', () => a]], [k + '-duree', ['Mois pour y arriver', () => d]]])),
};
const cibleDe = S => S.X?.cibles.find(c => c.id === S.F.cible);
const depart = (S, c, k) => { const v = c.prive.hypotheses?.[k] ?? CHAMPS[k][1]?.(c, S); return v === null || v === undefined ? '' : String(v).replace('.', ','); };
const lit = (S, c, k) => { const t = String(S.V['ra-' + k] ?? depart(S, c, k)).replace(/[\s\u00a0€%]/g, '').replace('−', '-').replace(',', '.'); return t === '' ? null : Number.isFinite(Number(t)) ? Number(t) : NaN; };
/** Ce qui est tapé, pour l'enregistrer. Renvoie null si un champ est illisible. */
export function hypotheses(S) { const c = cibleDe(S), h = Object.fromEntries(Object.keys(CHAMPS).map(k => [k, lit(S, c, k)])); return Object.values(h).some(Number.isNaN) ? null : h; }
export const champsRachat = Object.keys(CHAMPS).map(k => 'ra-' + k).concat('ra-note');

export function calculeRachat(S) {
  const c = cibleDe(S), h = Object.fromEntries(Object.keys(CHAMPS).map(k => [k, lit(S, c, k)]));
  const faux = Object.keys(CHAMPS).find(k => Number.isNaN(h[k]) || (h[k] < 0 && k !== 'ebe'));
  if (faux) return { erreur: `Vérifie « ${CHAMPS[faux][0]} ».` };
  const manque = ['prix', 'ebe', 'marge', 'fusion'].filter(k => h[k] === null);
  if (manque.length) return { erreur: `Il manque : ${manque.map(k => `« ${CHAMPS[k][0]} »`).join(', ')}.` };
  if (h.rotations && h.economie === null && h.autres === null) return { erreur: 'Indique ce que tu économises sur chaque benne vidée chez lui, ou 0.' };
  if (!h.prix) return { erreur: 'Le prix doit être plus grand que zéro.' };
  const S3 = SCENARIOS.map(([k, nom]) => ({ cle: k, nom, perte: h[k + '-perte'] ?? 0, atteint: h[k + '-atteint'] ?? 0, duree: h[k + '-duree'] ?? 1 }));
  if (S3.some(s => s.perte > 100 || s.atteint > 100)) return { erreur: 'Un pourcentage ne peut pas dépasser 100.' };
  const economies = (h.rotations ?? 0) * (h.economie ?? 0) * 12 + (h.autres ?? 0);
  return { economies, r: compare({ prix: h.prix, ebe: h.ebe, marge: h.marge, fusion: h.fusion, economies }, S3) };
}

const TRAITS = [['seul', 'Sans fusion', '--discret'], ['f', 'Favorable', '--serie-2'], ['c', 'Central', '--serie-1'], ['p', 'Prudent', '--serie-3']];
const series = r => ({ seul: r.seul, ...Object.fromEntries(r.scenarios.map(s => [s.cle, s])) });
let vu = null;
function courbe(r) {
  const L = series(r), l = Math.min(760, Math.max(280, innerWidth - 80)), ht = 280, g = 62, b = 28, h = 12;
  const n = Math.min(r.max, Math.max(24, Math.ceil((Math.max(...Object.values(L).map(s => s.mois ?? r.max)) + 12) / 12) * 12));
  const V = Object.values(L).flatMap(s => s.cumul.slice(0, n + 1)), bas = Math.min(...V), haut = Math.max(0, ...V);
  const brut = (haut - bas) / 4 || 1, p10 = 10 ** Math.floor(Math.log10(brut)), pas = [1, 2, 5, 10].map(k => k * p10).find(k => k >= brut), y0 = Math.floor(bas / pas) * pas, y1 = Math.ceil(haut / pas) * pas;
  const X = m => g + (l - g - 26) * m / n, Y = v => h + (ht - h - b) * (y1 - v) / (y1 - y0), G = []; for (let v = y0; v <= y1 + pas / 2; v += pas) G.push(Math.abs(v) < pas / 1e6 ? 0 : v);
  const an = n > 96 ? 24 : 12, A = []; for (let m = 0; m <= n; m += an) A.push(m);
  vu = { r, n, X, l, ht, h, b };
  return `<div class="legende">${TRAITS.map(([, t, v], i) => `<span><i style="border-top:${i ? '3px solid' : '2px dashed'} var(${v})"></i>${t}</span>`).join('')}</div>
<svg id="ra-courbe" viewBox="0 0 ${l} ${ht}" width="${l}" height="${ht}" tabindex="0" role="img" aria-label="Argent récupéré mois par mois, selon le scénario. Les mêmes chiffres sont dans le tableau.">
${G.map(v => `<line x1="${g}" x2="${l - 26}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 0 ? 'zero' : 'grille'}"/><text x="${g - 8}" y="${Y(v) + 4}" text-anchor="end">${!v ? '0 €' : Math.abs(y1 - y0) >= 4e6 ? nb(v / 1e6, 1).replace('-', '−') + ' M€' : nb(v / 1e3).replace('-', '−') + ' k€'}</text>`).join('')}
${A.map(m => `<text x="${X(m)}" y="${ht - 8}" text-anchor="middle">${m ? m / 12 + (m === 12 ? ' an' : ' ans') : 'Achat'}</text>`).join('')}
${TRAITS.map(([k, , v], i) => `<polyline points="${L[k].cumul.slice(0, n + 1).map((c, m) => `${X(m).toFixed(1)},${Y(c).toFixed(1)}`).join(' ')}" fill="none" stroke="var(${v})" stroke-width="2" stroke-linejoin="round" ${i ? '' : 'stroke-dasharray="6 5"'}/>`).join('')}
<line id="ra-repere" y1="${h}" y2="${ht - b}" hidden/></svg><p id="ra-lu" class="discret" aria-live="polite">Passe sur la courbe pour lire un mois.</p>`;
}
/** Lecture d'un mois sur la courbe, à la souris, au doigt ou aux flèches. */
export function litMois(e) {
  const svg = e.target.closest?.('#ra-courbe'); if (!svg || !vu) return;
  const auClavier = e.type === 'keydown';
  if (auClavier && !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  if (auClavier) { e.preventDefault(); vu.m = Math.min(vu.n, Math.max(0, (vu.m ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))); }
  else { const c = svg.getBoundingClientRect(), x = (e.clientX - c.left) * vu.l / c.width, x0 = vu.X(0); vu.m = Math.round(Math.min(vu.n, Math.max(0, (x - x0) / (vu.X(vu.n) - x0) * vu.n))); }
  const t = document.getElementById('ra-repere'), L = series(vu.r); t.setAttribute('x1', vu.X(vu.m)); t.setAttribute('x2', vu.X(vu.m)); t.removeAttribute('hidden');
  document.getElementById('ra-lu').innerHTML = `<strong>${vu.m ? 'Mois ' + vu.m : 'À l’achat'}</strong> : ${TRAITS.map(([k, n]) => `${n.toLowerCase()} <strong>${eur(L[k].cumul[vu.m])}</strong>`).join(', ')}`;
}

export function resultatRachat(S) {
  const { erreur, r, economies } = calculeRachat(S);
  if (erreur) return `<p>${esc(erreur)}</p>`;
  const C = r.scenarios.find(s => s.cle === 'c'), P = r.scenarios.find(s => s.cle === 'p'), tard = x => x ?? Infinity, mieux = r.scenarios.filter(s => tard(s.mois) < tard(r.seul.mois)).length;
  const avis = mieux === 3 ? 'Fusionner fait gagner du temps dans les trois scénarios.' : mieux ? `Fusionner fait gagner du temps dans ${mieux} scénario${mieux > 1 ? 's' : ''} sur 3 seulement. Dans le cas prudent, l’exploitation laissée seule fait ${tard(P.mois) > tard(r.seul.mois) ? 'mieux' : 'aussi bien'}.` : 'Fusionner ne fait gagner du temps dans aucun scénario. Mieux vaut laisser l’exploitation tourner seule, ou revoir le prix.';
  const F = [12, 24, 36, 60], T = [{ nom: 'Sans fusion', ...r.seul }, ...r.scenarios];
  return `<h2>Scénario central : remboursé en ${duree(C.mois, r.max)}</h2><p><strong>${avis}</strong> Au plus bas, il te faut ${eur(-C.creux)} dans le scénario central, et ${eur(-P.creux)} dans le prudent.</p>
${courbe(r)}<div class="defile"><table><thead><tr><th>Scénario</th><th>Remboursé en</th><th>Gain par an ensuite</th>${F.map(m => `<th>Après ${m / 12} an${m > 12 ? 's' : ''}</th>`).join('')}</tr></thead><tbody>${T.map(s => `<tr><td>${s.nom}</td><td><strong>${duree(s.mois, r.max)}</strong></td><td>${eur(s.annuel)}</td>${F.map(m => `<td>${eur(s.cumul[m])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="discret">Économies possibles : ${eur(economies)} par an, à partir du quatrième mois. Coût de fusion étalé sur un an. Calcul avant impôt et sans emprunt. « Sans fusion » : l’exploitation garde tous ses clients et rien ne change.</p>`;
}

const inspection = s => (s.derniere ? `<p>Dernière inspection le ${jour(s.derniere.le)}.${s.derniere.url ? ` ${lien(s.derniere.url, s.derniere.leRapport === s.derniere.le ? 'Lire le rapport' : `Lire le rapport du ${jour(s.derniere.leRapport)}`)}` : ''}</p>` : '');
const site = s => `<details id="ra-s-${esc(s.nom + s.commune).replace(/[^\w]/g, '')}"><summary>${esc(s.commune)} : ${esc(s.regime.toLowerCase())}${s.etat ? ', ' + esc(s.etat.toLowerCase()) : ''}</summary><div class="pile">${inspection(s)}${s.rubriques.length ? `<div class="defile"><table><thead><tr><th>Activité autorisée</th><th>Rubrique</th><th>Quantité au plus</th></tr></thead><tbody>${s.rubriques.map(r => `<tr><td>${esc(r.nature)}</td><td>${esc(r.numero)}</td><td>${r.quantite ? `${nb(r.quantite, 1)}\u00a0${esc(r.unite.replace(/^m2$/, 'm²').replace(/^m3$/, 'm³'))}` : 'non indiquée'}</td></tr>`).join('')}</tbody></table></div>` : '<p>Aucun détail publié sur ce qu’il peut recevoir.</p>'}</div></details>`;

function detail(S, c) {
  const f = c.fiche, Y = annees(c), v = x => (x === null || x === undefined ? 'non publié' : eur(x)), k = (...K) => `<div class="champs">${K.map(x => champ(S, 'ra-' + x, CHAMPS[x][0], 'inputmode="decimal"', depart(S, c, x))).join('')}</div>`;
  const faits = [f.creation && 'créée en ' + f.creation.slice(0, 4), f.effectif && f.effectif + ' salariés', f.etablissements && `${f.etablissements} établissement${f.etablissements > 1 ? 's' : ''}`].filter(Boolean).join(', ');
  return `<div class="rang bords"><h1>${esc(c.nom)}</h1>${bouton('cible', '', 'Toutes les exploitations')}</div>
<p>${esc(f.siege.adresse)}<br><span class="discret">${esc(faits)}</span><br>${lien('https://annuaire-entreprises.data.gouv.fr/entreprise/' + f.siren, 'Fiche publique de l’entreprise')}</p>
${f.manques.length ? `<p class="alerte"><strong>Sans réponse :</strong> ${f.manques.map(esc).join(', ')}. ${bouton('cibleRelire', f.siren, 'Relire les registres', 'lien')}</p>` : ''}
<section class="pile"><h2>À vérifier avant de parler du prix</h2><ul class="points">${c.points.map(p => `<li><strong>${p.grave ? 'Peut bloquer' : 'À prévoir'} : ${esc(p.titre)}</strong><br>${esc(p.detail)}${p.url ? ' ' + lien(p.url, 'La règle') : ''}</li>`).join('')}<li><strong>Toujours demander :</strong> une étude du sol, le bail ou le titre de propriété, les contrats des dix premiers clients, les crédits-bails des camions.</li></ul></section>
<section class="pile"><h2>Ses chiffres</h2>${Y.length ? `<div class="defile"><table><thead><tr><th>Clôture</th><th>Chiffre d’affaires</th><th>Marge brute</th><th>EBE</th><th>Source</th></tr></thead><tbody>${Y.map(x => `<tr><td>${jour(x.cloture)}</td><td>${v(x.ca)}</td><td>${v(x.marge)}</td><td>${v(x.ebe)}</td><td>${x.vendeur ? 'Vendeur' : 'Registre'}</td></tr>`).join('')}</tbody></table></div>` : '<p>Aucun compte pour l’instant.</p>'}${Y.filter(x => x.top3).map(x => `<p>En ${x.cloture.slice(0, 4)}, ses trois premiers clients font <strong>${x.top3}\u00a0%</strong> des factures, sur ${nb(x.clients)} clients.</p>`).join('')}
<div class="rang"><label class="bt">Importer un export comptable (FEC)<input class="invisible" id="ra-fec" type="file" accept=".txt,.csv" multiple></label>${c.prive.exercices?.length ? bouton('cibleSansFec', '', 'Retirer les chiffres du vendeur') : ''}</div><p class="discret">Demande au vendeur son fichier des écritures comptables, un par année. Il est lu sur cet appareil et n’est pas envoyé. Seuls les totaux de l’année sont enregistrés, sans aucun nom de client.</p></section>
${f.sites.length ? `<section class="pile"><h2>Ce que le site a le droit de faire</h2>${f.sites.map(site).join('')}</section>` : ''}
${f.parcelle || f.zones.length ? `<section class="pile"><h2>Le terrain du siège</h2>${f.parcelle ? `<p>Parcelle ${esc(f.parcelle.ref)} : ${nb(f.parcelle.m2)}\u00a0m². Le site peut en occuper d’autres : demande le plan cadastral.</p>` : ''}${f.zones.length ? `<p>Urbanisme : ${f.zones.map(z => `zone ${esc(z.libelle)}${z.long ? ', ' + esc(z.long.toLowerCase()) : ''}`).join(' ; ')}.</p>` : ''}</section>` : ''}
<section class="pile"><h2>Et si tu la rachetais ?</h2>${k('prix', 'ebe', 'marge', 'rotations', 'economie', 'autres', 'fusion')}<p class="discret">L’EBE et la marge partent de la moyenne des trois dernières années connues, pas de la meilleure.</p>
<details id="det-scenarios"><summary>Régler les trois scénarios</summary><div class="pile">${SCENARIOS.map(([x, n]) => `<h3>${n}</h3>${k(x + '-perte', x + '-atteint', x + '-duree')}`).join('')}<p class="discret">Ces pourcentages sont des hypothèses de départ, pas des statistiques. Change-les selon ce que tu sais.</p></div></details></section>
<section class="carte" id="ra-resultat">${resultatRachat(S)}</section>
<label>Ta note<textarea id="ra-note" rows="3" maxlength="300">${esc(S.V['ra-note'] ?? c.prive.note ?? '')}</textarea></label>
<div class="rang">${bouton('cibleGarder', c.id, 'Enregistrer', 'go')}${bouton('cibleRelire', f.siren, 'Relire les registres')}${bouton('cibleEffacer', c.id, 'Effacer cette exploitation', 'lien')}</div>
<p class="discret">Registres lus le ${jour(f.le)} : Annuaire des entreprises (Insee, INPI), ratios financiers INPI et BCE, Géorisques, cadastre et Géoportail de l’urbanisme (IGN). Personne d’autre que ton entreprise ne voit cette page. Elle aide à trier : l’expert-comptable et l’avocat restent nécessaires avant de signer.</p>`;
}

export function vueRachat(S) {
  const R = S.X;
  if (!R) return `<h1>Racheter une exploitation</h1>${choixAchat(S)}<p>${S.horsLigne ? 'Il faut du réseau pour voir les exploitations.' : 'Chargement…'}</p>`;
  const c = cibleDe(S);
  if (c) return detail(S, c);
  return `<h1>Racheter une exploitation</h1>${choixAchat(S)}
<section class="carte"><h2>Étudier une exploitation</h2><p>Tape son SIREN. L’appli lit les comptes publiés, ses autorisations, sa parcelle et l’urbanisme.</p><div class="scan"><input id="ra-siren" aria-label="SIREN, 9 chiffres" inputmode="numeric" placeholder="9 chiffres" value="${esc(S.V['ra-siren'] ?? '')}">${bouton('cibleChercher', '', 'Lire les registres', 'go')}</div><p class="discret">${lien('https://annuaire-entreprises.data.gouv.fr/', 'Trouver un SIREN')}. Les registres reçoivent ce numéro, pas ton nom.</p></section>
${R.cibles.length ? `<ul class="pistes">${R.cibles.map(x => { const Y = annees(x).find(y => y.ebe !== null && y.ebe !== undefined), n = x.points.filter(p => p.grave).length; return `<li><div><h2>${esc(x.nom)}</h2><p>${esc(x.fiche.siege.adresse)}</p></div><div><p>${Y ? `EBE ${Y.cloture.slice(0, 4)} : <strong>${eur(Y.ebe)}</strong>` : 'Résultat non publié'}</p><p>${n ? `${n} point${n > 1 ? 's' : ''} à vérifier d’abord` : 'Aucun blocage repéré'}</p></div>${x.prive.note ? `<p class="note">${esc(x.prive.note)}</p>` : ''}<div class="rang">${bouton('cible', x.id, 'Ouvrir', 'fort')}</div></li>`; }).join('')}</ul>` : ''}`;
}
export const dialoguesRachat = { effacerCible: c => boite('Effacer ' + esc(c.nom) + ' ?', `<p>La fiche, les chiffres du vendeur, ta simulation et ta note seront effacés.</p>${bouton('cibleEffacerOui', c.id, 'Effacer', 'go')}${fermer}`) };
