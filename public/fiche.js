import { esc, bouton, champ, boite, fermer, num, eur, kg, titre, passages, photos, heure } from './vues.js';

import { vidage } from './exutoires.js';

const TYPES = { commandes: 'Commandes', chantiers: 'Chantiers', bennes: 'Bennes', camions: 'Camions', traceurs: 'Traceurs' };
const STATUTS = { attente: 'À confirmer', proposee: 'Autre date proposée', acceptee: 'À poser', posee: 'Posée', pleine: 'À enlever', enlevee: 'À peser', terminee: 'Terminée', refusee: 'Refusée', annulee: 'Annulée' };
const nb = (n, un, des) => `${Number(n).toLocaleString('fr-FR')} ${n > 1 ? des : un}`;
const date = t => new Date(typeof t === 'number' ? t : t + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const instant = t => `${date(t)} à ${heure(t)}`;
const ouvrir = (type, id, texte, c = 'lien') => bouton('fiche', id, texte, c, type);
const table = (T, L) => `<div class="defile"><table class="histo"><thead><tr>${T.map(t => `<th>${t}</th>`).join('')}</tr></thead><tbody>${L.map(l => `<tr>${l.map((x, i) => `<td data-l="${T[i]}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

const LISTES = {
  commandes: (S, R) => table(['Commande', 'Chantier', 'Benne', 'État', 'Poids net'], R.lignes.map(c => [`${ouvrir('commande', c.id, esc(c.ref))}<br><span class="discret">${date(c.cree)}</span>`, `${esc(c.adresse)}<br><span class="discret">${[titre(S, c), c.nomClient, S.E.loueurs?.length > 1 && c.nomLoueur, c.recue].filter(Boolean).map(esc).join(', ')}</span>`, c.num ? num(c.num) : '', `${STATUTS[c.statut]}${c.archive ? '<br><span class="discret">Archivée</span>' : ''}`, c.net ? kg(c.net) : ''])),
  chantiers: (S, R) => table(['Chantier', 'Commandes', 'Bennes', 'Poids net', 'Problèmes', 'Dernière date'], R.lignes.map(c => [bouton('histoChantier', c.adresse, esc(c.adresse), 'lien'), c.commandes, c.bennes, kg(c.kg), c.problemes, date(c.jusque)])),
  bennes: (S, R) => table(['Benne', 'Taille', 'Chantiers', 'Dernier passage', ''], R.lignes.map(b => [ouvrir('benne', b.num, num(b.num)), b.vol + '\u00a0m³', b.sejours, b.vue ? date(b.vue) : 'Jamais sortie', b.etat === 'retiree' ? 'Retirée du parc' : b.sortie ? 'Sortie' : b.etat === 'controle' ? 'À contrôler' : 'Au dépôt'])),
  camions: (S, R) => table(['Camion', 'Plaque', 'Arrêts faits', 'Dernier arrêt', ''], R.lignes.map(k => [ouvrir('camion', k.id, esc(k.nom)), esc(k.plaque), k.arrets, k.vu ? date(k.vu) : '', k.etat === 'retire' ? 'Retiré' : ''])),
  traceurs: (S, R) => table(['Traceur', 'Benne', 'Posé le', 'Dernier signal', 'Pile', 'Bennes d’avant'], R.lignes.map(x => [esc(x.ref), ouvrir('benne', x.num, num(x.num)), date(x.depuis), x.vu ? instant(x.vu) : 'Aucun', x.pile === null ? '' : x.pile + '\u00a0%', x.avant.map(esc).join(', ')])),
};
const total = R => ({ commandes: nb(R.total, 'commande', 'commandes') + (R.kg ? `, ${kg(R.kg)} pesés` : ''), chantiers: nb(R.total, 'chantier', 'chantiers'), bennes: nb(R.total, 'benne', 'bennes'), camions: nb(R.total, 'camion', 'camions'), traceurs: nb(R.total, 'traceur', 'traceurs') })[R.type];
const AIDE = { commandes: 'Numéro, adresse, benne ou date', chantiers: 'Adresse ou ville', bennes: 'Numéro de benne', camions: 'Nom ou plaque', traceurs: 'Numéro de série ou benne' };

const lieu = (S, l, i) => `<li><strong>${i + 1}</strong> <span>${{ traceur: 'Position du traceur', pose: 'Position relevée à la pose', adresse: 'Adresse du chantier', commune: 'Centre de la commune' }[l.source]}, ${l.au === null ? 'depuis le ' + instant(l.du) : l.au - l.du < 6e4 ? 'le ' + instant(l.du) : `du ${instant(l.du)} au ${instant(l.au)}`}</span></li>`;
const lieux = (S, L) => (L?.length ? `<ol class="lieux">${L.map((l, i) => lieu(S, l, i)).join('')}</ol>` : '');
const fil = L => `<ol class="etapes">${L.map(e => `<li><span class="discret">${instant(e.le)}</span><div><strong>${esc(e.quoi)}</strong>${e.detail ? `<p>${esc(e.detail)}</p>` : ''}${e.par ? `<p class="discret">${esc(e.par)}</p>` : ''}</div></li>`).join('')}</ol>`;
const plan = (L = []) => (L.length ? '<svg id="trace" role="img" aria-label="Carte du parcours"></svg><div class="rang">' + bouton('zoomTrace', '2', 'Zoomer') + bouton('zoomTrace', '0.5', 'Dézoomer') + '</div>' : '');
const entretien = (k, v) => `<div class="scan"><input id="en-note" aria-label="Entretien fait" placeholder="Entretien fait" maxlength="300">${bouton('noterEntretien', v, 'Noter', 'fort', k)}</div>`;
const arrets = L => `<ul class="arrets">${L.map(a => `<li><span>${heure(a.le)}</span><span>${a.type === 'pose' ? 'Pose' : 'Enlèvement'} ${num(a.num)}</span><span>${a.commande ? ouvrir('commande', a.commande, esc(a.adresse)) : esc(a.adresse)}</span><span class="discret">${esc(a.par ?? '')}</span></li>`).join('')}</ul>`;

const FICHES = {
  commande(S, f) {
    const c = f.commande;
    return `<h1>${titre(S, c)}</h1><p>${esc(c.adresse)}<br><span class="discret">${[c.ref, c.nomClient, c.nomLoueur, c.confrere && 'passage assuré par ' + (c.confrere === true ? 'un confrère' : c.confrere), c.recue].filter(Boolean).map(esc).join(', ')}</span></p>${c.archive ? '<p class="alerte">Commande archivée : elle se consulte, mais ne se modifie plus.</p>' : ''}
<div class="deux"><section class="pile"><h2>Étapes</h2>${fil(f.etapes)}</section><div class="pile">${c.num ? `<p class="gros">${num(c.num)}</p>` : ''}<p><strong>${STATUTS[c.statut]}</strong></p>${c.net ? `<p>${kg(c.net)} net, ${S.E.dechets[c.constate].toLowerCase()}<br><span class="discret">Plein ${kg(c.plein)}, vide ${kg(c.vide)}${c.exutoireNom ? '<br>' + vidage(c) : ''}</span></p>` : ''}${'total' in c ? `<p><strong>${eur(c.total)} HT</strong></p>` : ''}${f.benne ? ouvrir('benne', f.benne, 'Tout l’historique de cette benne', 'fort') : ''}${passages(S, c, S.E.moi.droits.commandes >= 2 && !c.recue && !c.archive)}${photos(c)}</div></div>
${f.lieux?.length ? `<section class="pile"><h2>Où était la benne</h2>${plan(f.lieux)}${lieux(S, f.lieux)}</section>` : ''}`;
  },
  benne(S, f) {
    const b = f.benne, L = f.sejours, dehors = L.find(c => ['posee', 'pleine', 'enlevee'].includes(c.statut));
    return `<h1>Benne ${num(b.num)}</h1><p>${b.vol}\u00a0m³, dans le parc depuis le ${date(b.cree)}. ${b.retiree ? '<strong>Retirée du parc.</strong>' : dehors ? `<strong>Sortie : ${esc(dehors.adresse)}</strong>` : ''}</p>
${plan(L.flatMap(c => c.lieux ?? []))}
<div class="deux"><section class="pile"><h2>${L.length ? nb(L.length, 'chantier', 'chantiers') : 'Aucun chantier'}</h2>${L.map(c => `<article class="carte"><div class="rang bords"><strong>${esc(c.adresse)}</strong><span>${STATUTS[c.statut]}</span></div><p>${[c.poseLe && 'Posée le ' + date(c.poseLe), c.enleveLe && 'enlevée le ' + date(c.enleveLe), c.peseLe && c.net && kg(c.net) + ' net', 'total' in c && eur(c.total) + ' HT'].filter(Boolean).join(', ')}</p><p class="discret">${[titre(S, c), c.nomClient, c.recue].filter(Boolean).map(esc).join(', ')}</p>${c.lieux?.length > 1 ? `<p class="alerte">Elle a changé de place ${nb(c.lieux.length - 1, 'fois', 'fois')}.</p>${lieux(S, c.lieux)}` : ''}${photos(c)}${ouvrir('commande', c.id, 'Voir les étapes')}</article>`).join('')}</section>
<div class="pile">${f.transports ? `<section class="pile"><h2>Transports</h2>${f.transports.length ? `<p class="discret">Gardés 60 jours. Le chauffeur sait qui les ouvre.</p>${f.transports.map(j => bouton('trajetBenne', j, 'Trajet du ' + date(j), '', b.num)).join('')}` : '<p class="discret">Aucun trajet reçu ces 60 derniers jours.</p>'}</section>` : ''}
<section class="pile"><h2>Entretien et traceur</h2>${f.entretien && !b.retiree ? entretien('num', b.num) : ''}${f.evenements.length ? fil(f.evenements) : '<p class="discret">Rien de noté.</p>'}</section></div></div>`;
  },
  camion(S, f) {
    const k = f.camion, n = S.F.jours ?? 14, J = f.jours.slice(0, n);
    return `<h1>${esc(k.nom)}</h1><p>${esc(k.plaque)}${k.retire ? ' <strong>Retiré.</strong>' : ''}</p>
<div class="deux"><section class="pile"><h2>Tournées</h2>${J.map(j => `<article class="carte"><h3>${date(j.jour)}</h3>${j.arrets.length ? arrets(j.arrets) : '<p class="discret">Aucun arrêt enregistré.</p>'}${j.trajets.map(t => bouton('trajet', t.id, `Trajet de ${esc(t.par.split(/[ ,]/)[0])}, dès ${heure(t.debut)}`)).join('')}</article>`).join('') || '<p>Les arrêts s’inscrivent ici quand un chauffeur a choisi ce camion.</p>'}${f.jours.length > n ? bouton('joursPlus', '', 'Voir les jours d’avant') : ''}</section>
<section class="pile"><h2>Entretien</h2>${k.retire ? '' : entretien('camion', k.id)}${fil(f.evenements)}${k.retire ? '' : bouton('retirerCamion', k.id, 'Retirer ce camion')}</section></div>
<p class="discret">Le trajet détaillé est effacé après 60 jours. Les arrêts restent. Chaque ouverture d’un trajet est notée, et le chauffeur peut la voir.</p>`;
  },
};
const trajet = t => `<h1>${esc(t.titre)}, ${date(t.jour)}</h1>${t.par ? `<p>Chauffeur : ${esc(t.par)}</p>` : ''}${t.points.length ? plan(t.points) + `<p class="discret">De ${heure(t.points[0].le)} à ${heure(t.points.at(-1).le)}.</p>` : '<p>Aucune position ce jour-là.</p>'}${t.arrets.length ? `<section class="pile"><h2>${nb(t.arrets.length, 'arrêt', 'arrêts')}</h2>${arrets(t.arrets)}</section>` : ''}`;

/** Les lieux et le chemin à dessiner sur la carte de la fiche ouverte. */
export const aTracer = S => {
  const f = S.vue === 'historique' || S.vue === 'trajets' ? S.trajet ?? S.fiche : null;
  if (!f) return null;
  return f.points ? { chemin: f.points, points: [] } : { chemin: [], points: f.type === 'benne' ? f.sejours.flatMap(c => c.lieux ?? []) : f.lieux ?? [], cumul: f.type === 'benne' };
};
const attente = S => `<p>${S.horsLigne ? 'Il faut du réseau pour ouvrir l’historique.' : 'Chargement…'}</p>`;
const retour = () => `<div>${bouton('retour', '', 'Retour')}</div>`;
export function vueHistorique(S) {
  if (S.F.pile?.length) return retour() + (S.trajet ? trajet(S.trajet) : S.fiche ? FICHES[S.fiche.type](S, S.fiche) : attente(S));
  const T = S.E.historique, type = T.includes(S.F.histo) ? S.F.histo : T[0], R = S.H;
  return `<h1>Historique</h1><div class="rang" role="group" aria-label="Quoi">${T.map(k => `<button id="hi-${k}" data-a="histo" data-v="${k}" aria-pressed="${k === type}">${TYPES[k]}</button>`).join('')}</div>
<form id="f-cherche" class="scan"><input id="hi-q" aria-label="Chercher" placeholder="${AIDE[type]}" value="${esc(S.V['hi-q'] ?? '')}"><button class="fort" type="submit">Chercher</button></form>
${!R || R.type !== type ? attente(S) : `<h2>${R.total ? total(R) : R.q ? 'Rien trouvé' : 'Rien pour l’instant'}</h2>${R.total ? LISTES[type](S, R) : ''}${R.total > R.lignes.length ? `<div>${bouton('histoPlus', '', 'Voir la suite')}</div>` : ''}`}
${type === 'camions' ? `<section class="carte"><h2>Ajouter un camion</h2><div class="champs">${champ(S, 'cm-nom', 'Nom ou numéro', 'maxlength="40"')}${champ(S, 'cm-plaque', 'Plaque', 'autocapitalize="characters" maxlength="20"')}</div>${bouton('ajouterCamion', '', 'Ajouter', 'go')}<p class="discret">Le chauffeur choisit ensuite son camion dans Tournée.</p></section>` : ''}
${type === 'commandes' ? '<p class="discret">Une commande close passe aux archives après 90 jours, à la fin du mois.</p>' : ''}`;
}
export function vueTrajets(S) {
  if (S.F.pile?.length) return retour() + (S.trajet ? trajet(S.trajet) : attente(S));
  const M = S.M;
  return `<div>${bouton('va', 'tournee', 'Retour à la tournée')}</div><h1>Mes trajets</h1>${!M ? attente(S) : `<p>Ils sont effacés après 60 jours. Seuls toi, le patron et le responsable camions peuvent les ouvrir.</p>
${M.trajets.length ? `<div class="pile">${M.trajets.map(t => bouton('trajet', t.id, `${date(t.debut)}, ${heure(t.debut)}${t.vehicule ? ', ' + esc(t.vehicule) : ''}`)).join('')}</div>` : '<p>Aucun trajet gardé.</p>'}
<section class="pile"><h2>Qui les a ouverts</h2>${M.consultations.length ? table(['Personne', 'Trajet du', 'Ouvert le'], M.consultations.map(c => [esc(c.par), date(c.jour), instant(c.le)])) : '<p>Personne.</p>'}</section>`}`;
}
/** Dans Tournée : le camion du jour. */
export const monCamion = S => (!S.E.flotte?.length ? '' : S.E.monCamion ? `<p class="discret">Tu conduis ${esc(S.E.monCamion.nom)}. ${bouton('camions', '', 'Changer', 'lien')}</p>` : `<p><strong>Quel camion conduis-tu aujourd’hui ?</strong> ${bouton('camions', '', 'Choisir', 'lien')}</p>`);
export const dialoguesFiche = { camions: S => boite('Ton camion aujourd’hui', `${S.E.flotte.map(k => bouton('choisirCamion', k.id, esc(k.nom), S.E.monCamion?.id === k.id ? 'go' : '')).join('')}${fermer}`) };
