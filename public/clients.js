// Les clients d'un loueur : qui facturer, et à quel prix.
import { actifs, finie, esc, bouton, champ, choisir, eur, heure } from './vues.js';

const d = S => S.E.moi.droits;
export const voitClients = S => S.E.moi.role === 'loueur' && (d(S).commandes >= 1 || d(S).finances >= 1);
const tient = S => d(S).commandes >= 3 || d(S).finances >= 3;
/** La grille du loueur, avec les prix négociés de ce client. undefined pour qui n'a pas le droit aux prix. */
export const grille = (S, client) => S.E.tarifs && { ...S.E.tarifs, ...S.E.clients?.find(x => x.id === client)?.tarifs };

const INFOS = [['nom', 'Nom dans l’appli', 'maxlength="200"'], ['raison', 'Nom légal, sur les factures', 'maxlength="200"'], ['siret', 'SIRET', 'inputmode="numeric" maxlength="20"'], ['tva', 'Numéro de TVA', 'autocapitalize="characters" maxlength="20"'], ['adresse', 'Adresse de facturation', 'maxlength="300"'], ['email', 'E-mail de facturation', 'type="email" maxlength="200"'], ['contact', 'Contact', 'maxlength="100"'], ['tel', 'Téléphone', 'type="tel" maxlength="30"'], ['delai', 'Délai de paiement, en jours', 'inputmode="numeric" maxlength="2"']];
const PRIX = S => [['Prix HT par taille', S.E.volumes.map(v => ['v' + v, v + '\u00a0m³'])], ['À ajouter ou retirer selon le déchet', Object.entries(S.E.dechets)], ['Durée et priorité', [['jours', 'Jours inclus'], ['location', 'Jour en plus'], ['prio', 'Supplément prioritaire'], ['passage', 'Passage à vide']]], ['Poids', [['incGravats', 'Tonnes de gravats incluses'], ['supGravats', 'Tonne de gravats en plus'], ['incAutres', 'Tonnes incluses, autres déchets'], ['supAutres', 'Tonne en plus, autres déchets']]]];
const ecrit = n => (typeof n === 'number' ? String(n).replace('.', ',') : n ?? '');
const valeur = (c, k) => ecrit(k === 'nom' ? c.nom : c.facturation?.[k]);
export const cleChamp = (c, k) => `cl-${k}-${c.id}`;
/** Ce que la personne a changé dans la fiche, ou une phrase si un nombre est mal tapé. */
export function changements(S, c, lit) {
  const r = { id: c.id }, infos = {}, tarifs = {}, nombre = s => (/^-?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN);
  for (const [k, nom] of INFOS) { const v = lit(cleChamp(c, k)); if (v === undefined || v === valeur(c, k)) continue; if (k === 'nom') r.nom = v; else if (k !== 'delai') infos[k] = v; else if ((infos.delai = v === '' ? null : nombre(v)), Number.isNaN(infos.delai)) return `Vérifie ce champ : ${nom}.`; }
  if (c.tarifs) for (const [, L] of PRIX(S)) for (const [k, nom] of L) { const v = lit(cleChamp(c, k)); if (v === undefined || v === ecrit(c.tarifs[k])) continue; tarifs[k] = v === '' ? null : nombre(v); if (Number.isNaN(tarifs[k])) return `Vérifie ce prix : ${nom}.`; }
  if (Object.keys(infos).length) r.facturation = infos;
  if (Object.keys(tarifs).length) r.tarifs = tarifs;
  return Object.keys(r).length > 1 ? r : 'Rien n’a changé.';
}

const manque = c => { const f = c.facturation ?? {}, L = [['raison', 'nom légal'], ['siret', 'SIRET'], ['adresse', 'adresse'], ['email', 'e-mail']].filter(([k]) => !f[k]).map(x => x[1]); return L.length ? 'Il manque : ' + L.join(', ') : 'Prêt à facturer'; };
const negocies = c => { const n = Object.keys(c.tarifs ?? {}).length; return n ? `${n} prix négocié${n > 1 ? 's' : ''}` : ''; };

const enCours = (S, id) => S.commandes.filter(x => x.client === id && !['terminee', 'refusee', 'annulee'].includes(x.statut)).length;

function fiche(S, c) {
  const ok = tient(S), f = c.facturation ?? {}, L = S.C?.id === c.id ? S.C.changements : null;
  return `<div>${bouton('ouvreClient', '', 'Tous les clients')}</div><h1>${esc(c.nom)}</h1>${c.fin ? `<div class="alerte pile"><p>${finie(c, enCours(S, c.id), 'Le client')} ${c.finParMoi ? '' : 'Pour la reprendre, demande-lui un code et relie-le dans l’onglet « Équipe ».'}</p>${ok && c.finParMoi ? `<div>${bouton('reprendreLien', c.id, 'Reprendre la relation')}</div>` : ''}</div>` : ''}<p>${c.verifie ? 'Identité vérifiée par la plateforme. ' : ''}${manque(c)}.</p>
<fieldset style="border:0;padding:0;margin:0" class="pile large" ${ok ? '' : 'disabled'}><section class="pile"><h2>Pour facturer</h2><div class="champs">${INFOS.map(([k, n, plus]) => champ(S, cleChamp(c, k), n, plus + ' autocomplete="off"', valeur(c, k))).join('')}</div><p class="discret">Entre entreprises, le délai est de 30 jours si rien n’est convenu, et de 60 jours au plus.</p></section>
${c.tarifs && !c.fin ? `<section class="pile"><h2>Prix négociés</h2><p>Laisse vide pour suivre ta grille, écrite en gris. Seuls ton entreprise et le siège de ce client voient ces prix. Le chef de chantier et tes confrères ne les voient pas.</p>${PRIX(S).map(([n, K]) => `<h3>${n}</h3><div class="champs">${K.map(([k, t]) => champ(S, cleChamp(c, k), t, `inputmode="${n.startsWith('À') ? 'text' : 'decimal'}" autocomplete="off" placeholder="${ecrit(S.E.tarifs[k])}"`, ecrit(c.tarifs[k]))).join('')}</div>`).join('')}<p class="discret">Les commandes déjà passées gardent leur prix.</p></section>` : ''}
${ok ? bouton('enregistrerClient', c.id, 'Enregistrer', 'go') : ''}</fieldset>${ok && !c.fin ? `<div>${bouton('finirLien', c.id, 'Mettre fin à la relation', 'lien')}</div>` : ''}
<section class="pile"><h2>Changements</h2>${!L ? `<p class="discret">${S.horsLigne ? 'Il faut du réseau pour les lire.' : 'Chargement…'}</p>` : L.length ? `<ol class="etapes">${L.map(e => `<li><span class="discret">${new Date(e.le).toLocaleDateString('fr-FR')} à ${heure(e.le)}</span><div><strong>${esc(e.quoi)}</strong><p>${esc(e.detail)}</p><p class="discret">${esc(e.par)}</p></div></li>`).join('')}</ol>` : '<p class="discret">Aucun pour l’instant.</p>'}</section>`;
}

export function vueClients(S) {
  const L = actifs(S.E.clients), finis = (S.E.clients ?? []).filter(x => x.fin), c = S.E.clients?.find(x => x.id === S.F.client);
  if (c) return fiche(S, c);
  return `<h1>${L.length ? L.length + (L.length > 1 ? ' clients' : ' client') : 'Aucun client'}</h1>${d(S).commandes >= 2 ? `<section class="carte"><h2>Ajouter un client</h2><div class="scan"><input id="nouveauClient" aria-label="Nom du nouveau client" value="${esc(S.V.nouveauClient ?? '')}">${bouton('ajouterClient', '', 'Ajouter', 'fort')}</div></section>` : ''}
<div class="pile">${L.map(x => { const n = enCours(S, x.id); return `<article class="carte"><div class="rang bords"><div><h2>${esc(x.nom)}</h2><p class="discret">${[manque(x), negocies(x), n && `${n} commande${n > 1 ? 's' : ''} en cours`].filter(Boolean).join(' · ')}</p></div>${bouton('ouvreClient', x.id, 'Ouvrir la fiche')}</div></article>`; }).join('')}</div>${finis.length ? `<section class="pile"><h2>Relations terminées</h2>${finis.map(x => `<article class="carte"><div class="rang bords"><div><strong>${esc(x.nom)}</strong><p class="discret">${finie(x, enCours(S, x.id), 'Le client')}</p></div>${bouton('ouvreClient', x.id, 'Ouvrir la fiche')}</div></article>`).join('')}</section>` : ''}`;
}
