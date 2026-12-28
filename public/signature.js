import { esc, boite, bouton, fermer, heure } from './vues.js';

// Le même cadre que src/signatures.js. Les traits partent en nombres entiers, assez légers pour attendre le réseau avec l'action.
const L = 600, H = 260, PAS = 3, MAX = 3500;
let traits = [], points = 0;

const chemin = t => `M${t[0]} ${t[1]}` + (t.length > 2 ? t.slice(2).reduce((s, n, i) => s + (i % 2 ? ' ' : 'L') + n, '') : 'h.1');
const cadre = (T, plus = '') => `<svg class="signature" viewBox="0 0 ${L} ${H}" ${plus}>${T.map(t => `<path d="${chemin(t)}"/>`).join('')}</svg>`;

export const signature = () => (points < 5 ? null : traits.map(t => [...t]));
export function efface() { traits = []; points = 0; const s = document.getElementById('cadre-signature'); if (s) s.innerHTML = ''; }

/** Suit le doigt, le stylet ou la souris dans le cadre. */
export function prepare() {
  efface();
  const s = document.getElementById('cadre-signature'); let doigt = null, t, d;
  const ou = e => { const r = s.getBoundingClientRect(), borne = (v, m) => Math.round(Math.min(m, Math.max(0, v))); return [borne((e.clientX - r.left) * L / r.width, L), borne((e.clientY - r.top) * H / r.height, H)]; };
  s.addEventListener('pointerdown', e => {
    if (doigt !== null || points >= MAX) return;
    doigt = e.pointerId; s.setPointerCapture(doigt); t = ou(e); traits.push(t); points++;
    d = document.createElementNS('http://www.w3.org/2000/svg', 'path'); d.setAttribute('d', chemin(t)); s.append(d); e.preventDefault();
  });
  s.addEventListener('pointermove', e => {
    if (e.pointerId !== doigt || points >= MAX) return;
    for (const x of e.getCoalescedEvents?.() ?? [e]) { const p = ou(x); if (points < MAX && Math.hypot(p[0] - t.at(-2), p[1] - t.at(-1)) >= PAS) { t.push(...p); points++; } }
    d.setAttribute('d', chemin(t));
  });
  for (const f of ['pointerup', 'pointercancel']) s.addEventListener(f, e => { if (e.pointerId === doigt) doigt = null; });
}

export const dialoguesSignature = {
  /** a : l'action à confirmer, poser ou enlever. quoi : ce que la personne reconnaît. */
  signer: (a, c, quoi, nom) => boite('Fais signer sur place', `<p>${quoi}<br><span class="discret">${esc(c.adresse)}</span></p><label>Nom de la personne qui signe<input id="r-${c.id}" autocomplete="off" maxlength="100" value="${esc(nom)}"></label>
<div>${cadre([], 'id="cadre-signature" role="img" aria-label="Cadre pour signer avec le doigt"')}<div class="rang bords"><span class="discret">Signe avec le doigt. Le client et son loueur verront cette signature.</span>${bouton('effacerSignature', '', 'Effacer', 'lien')}</div></div>
${bouton(a, c.id, 'Confirmer avec la signature', 'go grand', 'signe')}${bouton(a, c.id, 'Personne ne peut signer', '', 'absent')}${fermer}`),
  signature: s => boite(`Signature de ${esc(s.nom)}`, `<p>${s.moment}, le ${new Date(s.le).toLocaleDateString('fr-FR')} à ${heure(s.le)}<br><span class="discret">${esc(s.ref)}, ${esc(s.adresse)}</span></p>${cadre(s.traits, `role="img" aria-label="Signature de ${esc(s.nom)}"`)}${fermer}`),
};
