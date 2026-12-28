import { esc, champ, bouton, boite, fermer, choisir } from './vues.js';

const euros = c => (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\u00a0€';
const jour = t => new Date(t).toLocaleDateString('fr-FR');
const nomMois = (m, seul) => new Date(m + '-15T12:00:00').toLocaleDateString('fr-FR', { month: 'long', ...(seul ? {} : { year: 'numeric' }) });
const Maj = s => s[0].toUpperCase() + s.slice(1);
const pct = n => String(n).replace('.', ',') + '\u00a0%';
const choixMois = (S, B) => `<div class="court ecran">${choisir(S, 'fa-mois', 'Mois', B.mois.map(m => [m, Maj(nomMois(m))]), B.choisi)}</div>`;

const partie = (titre, p, defaut) => `<div><h3>${titre}</h3><p>${p ? `${esc(p.raison)}<br>${esc(p.adresse)}<br>SIREN ${esc(p.siren)}${p.tva ? `<br>TVA ${esc(p.tva)}` : ''}` : defaut}</p></div>`;
/** Le détail d'un mois pour un loueur. La même page pour lui et pour la plateforme. */
function brouillon(B, l) {
  if (!l.lignes.length) return `<p>Rien à compter pour ${nomMois(B.choisi)}.</p>`;
  return `<div class="champs">${partie('De', B.emetteur, 'La plateforme')}${partie('Pour', l.identite, esc(l.nom))}</div>
<table><thead><tr><th>Désignation</th><th>Montant HT</th></tr></thead><tbody>${l.lignes.map(x => `<tr><td>${esc(x.quoi)}${x.ref ? `<br><span class="discret">${esc(x.ref)}, pesée le ${jour(x.peseLe)}. ${pct(x.taux)} de ${euros(x.prix * 100)}</span>` : ''}</td><td>${euros(x.centimes)}</td></tr>`).join('')}</tbody>
<tfoot><tr><td>Total HT</td><td>${euros(l.total.ht)}</td></tr><tr><td>TVA à ${pct(B.tva)}</td><td>${euros(l.total.tva)}</td></tr><tr><th>Total TTC</th><td><strong>${euros(l.total.ttc)}</strong></td></tr></tfoot></table>`;
}
const identite = (B, p, titre, pourquoi) => `<details id="det-identite" class="ecran" ${p ? '' : 'open'}><summary>${titre}</summary><div class="pile"><p>${pourquoi}</p><div class="champs">${[['raison', 'Nom de la société'], ['siren', 'SIREN', 'inputmode="numeric"'], ['adresse', 'Adresse du siège'], ['tva', 'Numéro de TVA, si tu en as un']].map(([k, n, plus]) => champ(B.S, 'fi-' + k, n, plus, p?.[k])).join('')}</div><div>${bouton('noterFacturation', '', 'Enregistrer', 'fort')}</div></div></details>`;

function entreConfreres(titre, L, qui) {
  return L.length ? `<section class="pile"><h2>${titre}\u00a0: ${euros(L.reduce((n, c) => n + c.prix, 0) * 100)} HT</h2><div class="defile"><table class="histo"><thead><tr><th>Commande</th><th>${qui}</th><th>Pesée le</th><th>Prix HT</th></tr></thead><tbody>${L.map(c => `<tr>${[['Commande', esc(c.ref)], [qui, esc(c.autre)], ['Pesée le', jour(c.peseLe)], ['Prix HT', euros(c.prix * 100)]].map(([n, v]) => `<td data-l="${n}"><span>${v}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>` : '';
}

export function vueFacturation(S) {
  const B = S.B && { ...S.B, S };
  if (!B) return `<h1>Facturation</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir cet écran.' : 'Calcul en cours…'}</p>`;
  return S.E.moi.plateforme ? plateforme(S, B) : loueur(S, B);
}

function loueur(S, B) {
  const a = B.abonnement, regle = S.E.moi.droits.finances >= 3;
  return `<div class="rang bords"><h1>${Maj(nomMois(B.choisi))}\u00a0: ${euros(B.total.ht)} HT à la plateforme</h1>${bouton('imprimer', '', 'Imprimer', 'ecran')}</div>${choixMois(S, B)}
<p class="alerte"><strong>Brouillon, ce n’est pas une facture.</strong> Rien n’est à payer.${B.etat === 'encours' ? ' Le mois n’est pas fini : le montant peut encore changer.' : ''}</p>
${brouillon(B, B)}
${entreConfreres('À recevoir de tes confrères', B.recevoir, 'De')}${entreConfreres('À payer à tes confrères', B.payer, 'À')}
${B.recevoir.length || B.payer.length ? '<p class="discret">Entre confrères, celui qui a fait le travail facture l’autre directement. L’appli ne le fait pas à sa place et ne prélève rien.</p>' : ''}
<p>${a ? `Abonnement depuis ${nomMois(a.depuis)}${a.fin ? `, arrêté fin ${nomMois(a.fin)}` : ''}\u00a0: ${euros(a.prix * 100)} HT par mois pour ton parc de ${a.bennes} ${a.bennes > 1 ? 'bennes' : 'benne'}.` : 'Tu n’as pas d’abonnement en cours.'} La commission est due par le loueur qui prend la commande d’un confrère. Tes propres clients n’en génèrent aucune.</p>
${regle ? identite(B, B.identite, 'Qui facturer', 'Ces informations iront sur tes factures. Seules ton entreprise et la plateforme les voient.') : ''}`;
}

function plateforme(S, B) {
  const T = B.tarifs, X = B.exemples, ouvert = B.loueurs.find(l => l.id === S.F.brouillon), fini = B.etat === 'prepare';
  if (ouvert) return `<div class="rang bords"><h1>${esc(ouvert.nom)}, ${nomMois(B.choisi)}</h1><div class="rang ecran">${bouton('brouillon', '', 'Retour')}${bouton('imprimer', '', 'Imprimer')}</div></div><p class="alerte"><strong>Brouillon, ce n’est pas une facture.</strong> Il n’a pas de numéro et n’a pas été envoyé.</p>${brouillon(B, ouvert)}`;
  const tot = B.loueurs.reduce((n, l) => n + l.total.ht, 0), com = l => l.lignes.filter(x => x.ref).reduce((n, x) => n + x.centimes, 0), c30 = S.E.confreres30;
  const manque = [!B.emetteur && 'l’identité de ta société', B.loueurs.some(l => l.lignes.length && !l.identite) && 'le SIREN et l’adresse de chaque loueur, tapés par lui', 'les délais de paiement, les pénalités de retard et l’indemnité de 40 €', 'une plateforme agréée par l’État pour envoyer les factures électroniques'].filter(Boolean);
  return `<h1>${Maj(nomMois(B.choisi))}\u00a0: ${euros(tot)} HT à facturer</h1>${choixMois(S, B)}
<div class="rang bords"><p>${fini ? 'Mois préparé : ces montants ne changent plus.' : B.etat === 'encours' ? 'Le mois n’est pas fini. Les montants suivent l’activité.' : B.peutPreparer ? 'Mois fini. Prépare-le pour figer les montants.' : `Prépare d’abord ${nomMois(B.suivant)}.`}</p>${B.peutPreparer ? bouton('preparerMois', B.choisi, `Préparer ${nomMois(B.choisi, true)}`, 'go') : B.peutRefaire ? bouton('preparerMois', B.choisi, 'Recalculer ce mois') : ''}</div>
<div class="defile"><table class="histo"><thead><tr><th>Loueur</th><th>Bennes</th><th>Abonnement</th><th>Commissions</th><th>Total HT</th><th></th></tr></thead><tbody>${B.loueurs.map(l => { const a = l.abonnement; return `<tr><td data-l="Loueur"><strong>${esc(l.nom)}</strong>${l.identite ? '' : '<br><span class="discret">SIREN manquant</span>'}</td><td data-l="Bennes"><span>${l.bennes}</span></td><td data-l="Abonnement"><span>${euros(l.total.ht - com(l))}</span><br>${a?.fin ? `<span class="discret">Arrêté fin ${nomMois(a.fin)}</span>` : bouton('abonnement', l.id, a ? `Depuis ${nomMois(a.depuis)}` : 'Démarrer', 'lien')}</td><td data-l="Commissions"><span>${euros(com(l))}</span></td><td data-l="Total HT"><strong>${euros(l.total.ht)}</strong></td><td data-l="">${l.lignes.length ? bouton('brouillon', l.id, 'Voir le brouillon', 'lien') : ''}</td></tr>`; }).join('')}</tbody></table></div>
<section class="pile"><h2>Prix de l’abonnement, HT par mois</h2><div class="champs">${champ(S, 'ab-seuil', 'Petit parc : jusqu’à combien de bennes ?', `inputmode="numeric" placeholder="Exemple : ${X.seuil}"`, T?.seuil)}${champ(S, 'ab-petit', 'Petit parc, en €', `inputmode="numeric" placeholder="Exemple : ${X.petit}"`, T?.petit)}${champ(S, 'ab-grand', 'Au-dessus, en €', `inputmode="numeric" placeholder="Exemple : ${X.grand}"`, T?.grand)}</div><div>${bouton('fixerAbonnement', '', T ? 'Changer les prix' : 'Fixer les prix', 'fort')}</div><p class="discret">${T && ['petit', 'grand', 'seuil'].every(k => T[k] === X[k]) ? 'Ce sont les valeurs d’exemple, pas des prix décidés. ' : ''}Un nouveau prix vaut pour tous les mois qui ne sont pas encore préparés.</p></section>
<section class="pile"><h2>Commission entre confrères</h2><div class="court">${champ(S, 'taux-c', 'Taux, en %', `inputmode="decimal" placeholder="Exemple : ${X.taux}"`, B.taux === null ? '' : String(B.taux).replace('.', ','))}</div><div>${bouton('tauxConfreres', '', B.taux === null ? 'Fixer le taux' : 'Changer le taux', 'fort')}</div><p class="discret">${B.taux === X.taux ? 'C’est la valeur d’exemple, pas un taux décidé. ' : ''}Payée par le loueur qui prend la commande, sur le prix convenu. Le taux s’applique aux prochaines commandes proposées. Sur 30 jours\u00a0: ${c30.n} ${c30.n > 1 ? 'commandes terminées' : 'commande terminée'}, ${euros(c30.prix * 100)} HT entre confrères, ${euros(c30.commission * 100)} de commission.</p></section>
<section class="pile"><h2>Avant de vraies factures</h2><p>L’appli prépare les montants. Il manque encore\u00a0:</p><ul>${manque.map(x => `<li>${x}</li>`).join('')}</ul></section>
${identite(B, B.emetteur, 'Identité de ta société', 'Elle figurera en haut de chaque facture.')}`;
}

export const dialoguesFacturation = {
  abonnement(S, l) {
    const a = l.abonnement, B = S.B, prix = l.prix === null ? '' : `${euros(l.prix * 100)} HT par mois, pour ${l.bennes} ${l.bennes > 1 ? 'bennes' : 'benne'}.`;
    if (!B.tarifs) return boite('Démarrer un abonnement', `<p>Fixe d’abord le prix de l’abonnement, plus bas sur cette page.</p>${fermer}`);
    return a ? boite('Arrêter l’abonnement', `<p>${esc(l.nom)}<br>${prix}</p><p>Le mois commencé reste compté en entier.</p>${bouton('arreterAbonnement', l.id, 'Arrêter l’abonnement', 'go')}${fermer}`)
      : boite('Démarrer un abonnement', `<p>${esc(l.nom)}<br>${prix}</p><label>Premier mois compté<select id="ab-depuis">${B.debuts.map(m => `<option value="${m}">${Maj(nomMois(m))}</option>`).join('')}</select></label>${bouton('abonner', l.id, 'Démarrer', 'go')}${fermer}`);
  },
};
