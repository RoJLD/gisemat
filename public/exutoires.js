// Vider une benne ailleurs qu'au dépôt : une décharge, un centre de tri, un recycleur.
import { esc, bouton, boite, fermer, num } from './vues.js';

const options = (L, choisi) => L.map(([v, n]) => `<option value="${esc(v)}" ${v === choisi ? 'selected' : ''}>${esc(n)}</option>`).join('');
export const peutVider = (S, c) => { const d = S.E.moi.droits; return !!S.E.exutoires?.length && (d.camions >= 2 || d.bascule >= 2) && c.statut === 'enlevee' && !c.attend && !c.confie && !c.plein; };
export const vider = (S, c, k = 'fort') => (peutVider(S, c) ? bouton('vider', c.id, 'Vidée à l’exutoire', k) : '');
/** Dans Tournée : les bennes pleines enlevées, pas encore vidées. */
export function aVider(S) {
  const L = S.commandes.filter(c => peutVider(S, c));
  return L.length ? `<section class="pile"><h2>Dans le camion</h2>${L.map(c => `<div class="carte rang bords" style="display:flex"><div>${num(c.num)}<p class="discret">${S.E.dechets[c.dechet]}, ${esc(c.adresse)}</p></div>${vider(S, c)}</div>`).join('')}<p class="discret">Si tu la ramènes au dépôt, il n’y a rien à faire : elle sera pesée à la bascule.</p></section>` : '';
}
/** Où une benne a été vidée, pour le bon de pesée. */
export const vidage = c => (c.exutoireNom ? `Vidée chez ${esc(c.exutoireNom)}${c.ticket ? ', bon ' + esc(c.ticket) : ''}` : '');

const FINAL = [['', 'Selon le code'], ['reutilisation', 'Réutilisation'], ['recyclage', 'Recyclage'], ['valorisation', 'Autre valorisation'], ['elimination', 'Élimination']];
export function sectionExutoires(S) {
  if (S.E.moi.droits.bascule < 3) return '';
  return `<section class="pile"><h2>Exutoires</h2><p>Les sites où tes camions vident les bennes. Le chauffeur choisit le site et recopie le bon de pesée.</p>${(S.E.exutoires ?? []).map(e => { const n = Object.keys(S.E.dechets).filter(k => !e.traitements[k]?.code || !e.traitements[k].final).length; return `<div class="carte rang bords" style="display:flex"><div><strong>${esc(e.nom)}</strong><p class="discret">${esc(e.adresse)}${e.siret ? '' : '<br>Il manque le SIRET'}${n ? `<br>Traitement à compléter pour ${n} déchet${n > 1 ? 's' : ''}` : ''}</p></div>${bouton('exutoire', e.id, 'Ouvrir')}</div>`; }).join('')}<div>${bouton('exutoire', '', 'Ajouter un exutoire', 'fort')}</div></section>`;
}
export const dialoguesExutoires = {
  exutoire(S, e = { id: '', nom: '', siret: '', adresse: '', traitements: {} }) {
    const codes = [['', 'Pas de code'], ...Object.entries(S.E.traitements).map(([k, n]) => [k, `${k}, ${n.toLowerCase()}`])];
    return boite(e.id ? esc(e.nom) : 'Ajouter un exutoire', `<label>Nom de l’entreprise<input id="xu-nom" maxlength="120" value="${esc(e.nom)}"></label><label>SIRET du site<input id="xu-siret" inputmode="numeric" maxlength="20" value="${esc(e.siret)}"></label><label>Adresse du site<input id="xu-adresse" maxlength="200" value="${esc(e.adresse)}"></label>
<h3>Ce que le site fait de chaque déchet</h3><p class="discret">Demande-lui le code de traitement. Laisse vide ce qu’il n’accepte pas.</p>${Object.entries(S.E.dechets).map(([k, n]) => `<fieldset style="border:0;padding:0;margin:0" class="pile"><legend><strong>${n}</strong></legend><label>Code<select id="xu-c-${k}">${options(codes, e.traitements[k]?.code ?? '')}</select></label><label>Traitement final<select id="xu-f-${k}">${options(FINAL, e.traitements[k]?.final ?? '')}</select></label></fieldset>`).join('')}
${bouton('exutoireOk', e.id, 'Enregistrer', 'go')}${e.id ? bouton('retirerExutoire', e.id, 'Ne plus utiliser ce site') : ''}${fermer}`);
  },
  vider(S, c) {
    return boite('Vider ' + num(c.num), `<p>${esc(c.adresse)}</p><label>Où ?<select id="vi-ou">${options([['', 'Choisir'], ...S.E.exutoires.map(e => [e.id, e.nom])], S.E.exutoires.length === 1 ? S.E.exutoires[0].id : '')}</select></label><p class="discret">Recopie les poids du bon remis par le site.</p><label>Camion plein, en kg<input id="vi-plein" inputmode="numeric"></label><label>Camion vide, en kg<input id="vi-vide" inputmode="numeric"></label><label>Numéro du bon<input id="vi-ticket" maxlength="40" autocomplete="off"></label>
<label>Déchet constaté<select id="vi-dechet">${options(Object.entries(S.E.dechets), c.dechet)}</select></label><label>État de la benne<select id="vi-etat">${options([['oui', 'Bon état'], ['non', 'À contrôler']], 'oui')}</select></label>${bouton('viderOk', c.id, 'Enregistrer le vidage', 'go')}${fermer}`);
  },
};
