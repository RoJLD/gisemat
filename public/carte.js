// Carte sans service extérieur : contours des départements, et chaque chantier au centre de sa commune.
const KX = Math.cos(46.6 * Math.PI / 180) * 111.32, KY = 111.32, xy = o => [o.lon * KX, -o.lat * KY];
let fond, C = null;
const contours = () => (fond ??= fetch('/departements.json').then(r => r.json()).then(D => D.map(([, P]) => P.map(p => 'M' + p.map(([lon, lat]) => (lon * KX).toFixed(1) + ' ' + (-lat * KY).toFixed(1)).join('L') + 'Z').join('')).join('')).catch(() => { fond = null; return ''; }));

export const ACTIVES = ['attente', 'proposee', 'acceptee', 'posee', 'pleine'];
/** Un point par commune, sans les commandes confiées à un confrère : [{ ville, ou, commandes }] */
export const points = S => Object.values(Object.groupBy(S.commandes.filter(c => c.ou && !c.confie && ACTIVES.includes(c.statut)), c => c.ou.ville)).map(L => ({ ville: L[0].ou.ville, ou: L[0].ou, commandes: L }));
export const distance = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return Math.round(12742 * Math.asin(Math.sqrt(h)) * 1.3); };

function cadre(S, svg) {
  const P = [...points(S).map(p => xy(p.ou)), ...(S.E.depot?.ou ? [xy(S.E.depot.ou)] : [])], L = P.length ? P : [[-5 * KX, -51.1 * KY], [9.6 * KX, -41.3 * KY]];
  const X = L.map(p => p[0]), Y = L.map(p => p[1]), l = svg.clientWidth, h = svg.clientHeight, w = Math.max(12, Math.max(...X) - Math.min(...X)) * 1.5, v = Math.max(12, Math.max(...Y) - Math.min(...Y)) * 1.5;
  C = { x: (Math.min(...X) + Math.max(...X)) / 2, y: (Math.min(...Y) + Math.max(...Y)) / 2, k: Math.min(l / w, h / v) };
}
export const recadre = () => { C = null; };
export const zoome = f => { if (C) C.k = Math.min(40, Math.max(0.3, C.k * f)); };

export async function monte(S, esc) {
  const svg = document.getElementById('carte'), chemin = await contours();
  if (!svg?.isConnected) return;
  const trace = () => {
    if (!C) cadre(S, svg);
    const l = svg.clientWidth, h = svg.clientHeight, X = x => (x - C.x) * C.k + l / 2, Y = y => (y - C.y) * C.k + h / 2, place = o => { const [x, y] = xy(o); return `translate(${X(x)} ${Y(y)})`; };
    const pas = [1, 2, 5, 10, 20, 50, 100, 200].find(p => p * C.k >= 60) ?? 200;
    // Un nom qui en recouvrirait un autre, ou un point, est omis : il se lit en touchant le point
    const court = v => v.replace(/ Arrondissement$/, ''), L = points(S).sort((a, b) => (b.ville === S.F.point) - (a.ville === S.F.point) || b.commandes.length - a.commandes.length), B = L.map(p => { const [x, y] = xy(p.ou); return [X(x) - 17, Y(y) - 17, X(x) + 17, Y(y) + 17]; }), noms = [];
    const libre = b => !B.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    if (S.E.depot?.ou) { const [x, y] = xy(S.E.depot.ou); B.push([X(x) - 11, Y(y) - 11, X(x) + 11, Y(y) + 11]); }
    for (const [o, t] of [...L.map(p => [p.ou, court(p.ville)]), ...(S.E.depot?.ou ? [[S.E.depot.ou, 'Dépôt']] : [])]) {
      const [x, y] = xy(o), w = t.length * 4 + 4;
      for (const dy of [33, -23]) { const b = [X(x) - w, Y(y) + dy - 13, X(x) + w, Y(y) + dy + 3]; if (libre(b)) { B.push(b); noms.push(`<text x="${X(x)}" y="${Y(y) + dy}" text-anchor="middle">${esc(t)}</text>`); break; } }
    }
    svg.innerHTML = `<path d="${chemin}" transform="translate(${l / 2 - C.x * C.k} ${h / 2 - C.y * C.k}) scale(${C.k})" fill="var(--fond)" stroke="var(--trait)" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
${S.E.depot?.ou ? `<g transform="${place(S.E.depot.ou)}"><rect x="-9" y="-9" width="18" height="18" fill="var(--encre)" stroke="var(--fond)" stroke-width="2"/></g>` : ''}
${points(S).map(p => { const c = p.commandes.some(c => c.statut === 'pleine' || c.reste < 0) ? 'var(--plein)' : p.commandes.some(c => c.statut === 'posee') ? 'var(--encre)' : 'var(--bleu)'; return `<g data-a="point" data-v="${esc(p.ville)}" tabindex="0" role="button" aria-label="${esc(p.ville)}, ${p.commandes.length}" transform="${place(p.ou)}"><circle r="22" fill="transparent"/><circle r="15" fill="${c}" stroke="${S.F.point === p.ville ? 'var(--bleu)' : 'var(--fond)'}" stroke-width="${S.F.point === p.ville ? 5 : 2}"/><text class="nb" y="5" text-anchor="middle">${p.commandes.length}</text></g>`; }).join('')}
${noms.join('')}
<path d="M14 ${h - 16}v5h${pas * C.k}v-5" fill="none" stroke="var(--encre)" stroke-width="2"/><text x="${22 + pas * C.k}" y="${h - 10}">${pas} km</text>`;
  };
  trace();
  let d = null;
  svg.onpointerdown = e => { d = { x: e.clientX, y: e.clientY, bouge: false }; };
  svg.onpointermove = e => { if (!d || !e.buttons) return; const x = e.clientX - d.x, y = e.clientY - d.y; if (!d.bouge && Math.hypot(x, y) < 6) return; if (!d.bouge) { d.bouge = true; svg.setPointerCapture(e.pointerId); } C.x -= x / C.k; C.y -= y / C.k; d.x = e.clientX; d.y = e.clientY; trace(); };
  svg.onpointerup = svg.onpointercancel = () => { d = null; };
}
