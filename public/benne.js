// La page ouverte par l'étiquette d'une benne, sans compte. Elle ne sait rien du chantier ni du client.
import { appel } from './reseau.js';
import { litEtiquette } from './etiquette.js';

const app = document.getElementById('benne'), e = litEtiquette(location.href);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
if (!e?.jeton) app.innerHTML = '<h1>Cette étiquette est illisible</h1><p>Scanne-la de nouveau, ou appelle le loueur de la benne.</p>';
else {
  app.innerHTML = `<form class="pile"><h1>La benne <span style="white-space:nowrap">${esc(e.num)}</span> est pleine\u00a0?</h1><p>Préviens le loueur. Il vérifiera avant d’envoyer un camion.</p>
<label>Ton nom ou ton entreprise, si tu veux<input name="nom" maxlength="60" autocomplete="name"></label><label>Un mot pour le loueur, si tu veux<input name="note" maxlength="200" autocomplete="off"></label>
<p class="discret">Le loueur et son client lisent ce que tu écris. C’est effacé au bout de 90 jours.</p><button class="go">Oui, elle est pleine</button><p id="avis" role="alert"></p></form>`;
  const f = app.querySelector('form');
  f.addEventListener('submit', async v => {
    v.preventDefault(); const b = f.querySelector('button'), avis = f.querySelector('#avis'); b.disabled = true; avis.textContent = '';
    try {
      const r = await appel('POST', '/api/benne', { jeton: e.jeton, nom: f.elements.nom.value, note: f.elements.note.value });
      app.innerHTML = `<h1>Merci, c’est envoyé</h1><p>Le loueur sait que la benne ${esc(r.num)} est signalée pleine. L’enlèvement n’est pas encore prévu : il décide avec son client.</p>`;
    } catch (x) { avis.textContent = x.code ? x.message : 'Pas de réseau. Rapproche-toi de la rue et recommence.'; b.disabled = false; }
  });
}
