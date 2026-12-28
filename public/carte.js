// Fond Plan IGN, avec les contours des départements dessous quand il n'y a pas de réseau. Unités : Mercator, le monde fait N de large.
const N = 2 ** 20, X0 = lon => (lon + 180) / 360 * N, Y0 = lat => (0.5 - Math.asinh(Math.tan(lat * Math.PI / 180)) / (2 * Math.PI)) * N, xy = o => [X0(o.lon), Y0(o.lat)];
const TUILE = (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`;
const K = z => 256 * 2 ** z / N, SVG = 'http://www.w3.org/2000/svg';
let fond, C = null, elt = null, trace = () => {};
const contours = () => (fond ??= fetch('/departements.json').then(r => r.json()).then(D => D.map(([, P]) => P.map(p => 'M' + p.map(([lon, lat]) => Math.round(X0(lon)) + ' ' + Math.round(Y0(lat))).join('L') + 'Z').join('')).join('')).catch(() => { fond = null; return ''; }));

export const ACTIVES = ['attente', 'proposee', 'acceptee', 'posee', 'pleine'];
/** Les chantiers en cours, sans les commandes confiées à un confrère. */
export const chantiers = S => S.commandes.filter(c => c.ou && !c.confie && ACTIVES.includes(c.statut));
export const parties = S => (S.E.bennes ?? []).filter(b => b.partie);
/** Kilomètres par la route, à peu près : 1,3 fois le vol d'oiseau. */
export const distance = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return Math.round(12742 * Math.asin(Math.sqrt(h)) * 1.3); };

function cadre(S, svg) {
  const P = [...chantiers(S).map(c => xy(c.ou)), ...(S.E.camions ?? []).map(xy), ...parties(S).map(b => xy(b.partie)), ...(S.E.depot?.ou ? [xy(S.E.depot.ou)] : [])], L = P.length ? P : [[X0(-5), Y0(51.1)], [X0(9.6), Y0(41.3)]];
  const X = L.map(p => p[0]), Y = L.map(p => p[1]), l = svg.clientWidth, h = svg.clientHeight, w = Math.max(60, (Math.max(...X) - Math.min(...X)) * 1.4), v = Math.max(60, (Math.max(...Y) - Math.min(...Y)) * 1.4);
  C = { x: (Math.min(...X) + Math.max(...X)) / 2, y: (Math.min(...Y) + Math.max(...Y)) / 2, k: Math.min(l / w, h / v, K(17)) };
}
export const recadre = () => { C = null; };
export const zoome = f => { if (C) C.k = Math.min(K(19), Math.max(K(5), C.k * f)); };

function tuiles(g, l, h, C) {
  const z = Math.min(19, Math.max(5, Math.round(Math.log2(C.k * N / 256)))), t = N / 2 ** z, vues = new Set();
  for (let x = Math.floor((C.x - l / 2 / C.k) / t); x <= (C.x + l / 2 / C.k) / t; x++) for (let y = Math.floor((C.y - h / 2 / C.k) / t); y <= (C.y + h / 2 / C.k) / t; y++) {
    if (x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) continue;
    const cle = `${z}-${x}-${y}`; vues.add(cle);
    let i = g.querySelector(`[data-t="${cle}"]`);
    if (!i) { i = document.createElementNS(SVG, 'image'); i.dataset.t = cle; i.onerror = () => i.remove(); i.setAttribute('href', TUILE(z, x, y)); g.append(i); }
    // Un demi-pixel de plus cache le joint entre deux images
    for (const [a, v] of [['x', (x * t - C.x) * C.k + l / 2], ['y', (y * t - C.y) * C.k + h / 2], ['width', t * C.k + 0.5], ['height', t * C.k + 0.5]]) i.setAttribute(a, v);
  }
  for (const i of [...g.children]) if (!vues.has(i.dataset.t)) i.remove();
}

function objets(S, esc, l, h) {
  const px = o => { const [x, y] = xy(o); return [(x - C.x) * C.k + l / 2, (y - C.y) * C.k + h / 2]; }, B = [], noms = [], G = [], choisi = new Set((S.F.point ?? '').split(','));
  // Les chantiers trop proches à cette échelle forment un seul point
  for (const c of chantiers(S)) { const p = px(c.ou), g = G.find(g => Math.hypot(g.p[0] - p[0], g.p[1] - p[1]) < 32); g ? g.L.push(c) : G.push({ p, L: [c] }); }
  const point = (id, p, nom, dessin, dit, plus = '') => { const sel = id.split(',').some(i => choisi.has(i)); return `<g data-a="point" data-v="${esc(id)}" tabindex="0" role="button" aria-label="${esc(dit)}" class="${sel ? 'choisi' : ''} ${plus}" transform="translate(${p[0]} ${p[1]})"><circle r="22" fill="transparent"/>${dessin}</g>`; };
  const bruts = [];
  for (const { p, L } of G) {
    const bouge = L.some(c => c.bouge), rouge = bouge || L.some(c => c.statut === 'pleine' || c.reste < 0), nom = L.length === 1 ? L[0].num ?? 'À poser' : L.every(c => c.adresse === L[0].adresse) ? L[0].adresse.split(',')[0] : L[0].ou.ville.replace(/ Arrondissement$/, '');
    bruts.push([p, nom, point(L.map(c => c.id).join(','), p, nom, `<circle r="15" class="rond" fill="var(--${rouge ? 'plein' : L.some(c => c.statut === 'posee') ? 'encre' : 'bleu'})"/><text class="nb" y="5" text-anchor="middle">${bouge ? '!' : L.length}</text>`, `${nom}, ${L.length > 1 ? L.length + ' chantiers' : 'un chantier'}${bouge ? ', benne déplacée' : ''}`)]);
  }
  for (const b of parties(S)) bruts.push([px(b.partie), b.num, point('benne:' + b.num, px(b.partie), b.num, '<circle r="15" class="rond" fill="var(--plein)"/><text class="nb" y="5" text-anchor="middle">!</text>', b.num + ', loin du dépôt')]);
  for (const k of S.E.camions ?? []) bruts.push([px(k), k.nom, point('camion:' + k.id, px(k), k.nom, '<rect class="rond" x="-19" y="-13" width="38" height="26" rx="4" fill="var(--bleu)"/><path d="M-12 5V-6H3V5M3-2H8L12 2V5H-12" fill="none" stroke="var(--fond)" stroke-width="2"/><circle cx="-6" cy="6" r="2.5" fill="var(--fond)"/><circle cx="7" cy="6" r="2.5" fill="var(--fond)"/>', 'Camion de ' + k.nom, Date.now() - k.le > 120000 ? 'vieux' : '')]);
  if (S.E.depot?.ou) bruts.unshift([px(S.E.depot.ou), 'Dépôt', `<rect class="rond" x="-10" y="-10" width="20" height="20" fill="var(--encre)" transform="translate(${px(S.E.depot.ou).join(' ')})"/>`]);
  // Un nom qui en recouvrirait un autre, ou un point, est omis : il se lit en touchant le point
  for (const [[x, y]] of bruts) B.push([x - 17, y - 17, x + 17, y + 17]);
  for (const [[x, y], t] of bruts) { const w = t.length * 4 + 4; for (const dy of [33, -23]) { const b = [x - w, y + dy - 13, x + w, y + dy + 3]; if (!B.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) { B.push(b); noms.push(`<text x="${x}" y="${y + dy}" text-anchor="middle">${esc(t)}</text>`); break; } } }
  const km = C.k * N / (40075 * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * C.y / N))))), pas = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(p => p * km >= 60) ?? 200;
  return bruts.map(b => b[2]).join('') + noms.join('') + `<path d="M14 ${h - 16}v5h${pas * km}v-5" fill="none" stroke="var(--encre)" stroke-width="2"/><text x="${22 + pas * km}" y="${h - 10}">${pas < 1 ? pas * 1000 + ' m' : pas + ' km'}</text>`;
}

// La petite carte d'une fiche : un chemin, ou les endroits où une benne a été.
let F = null;
export const zoomeFiche = f => { if (F) { F.V.k = Math.min(K(19), Math.max(K(5), F.V.k * f)); F.trace(); } };
export function traceFiche(d) {
  const svg = document.getElementById('trace');
  if (!svg || !d) { F = null; return; }
  const cle = JSON.stringify([d.chemin.length, d.chemin.at(-1)?.le, d.points]);
  if (F?.cle === cle) { svg.replaceWith(F.svg); F.trace(); return; }
  svg.innerHTML = '<g></g><g></g>';
  const P = (d.chemin.length ? d.chemin : d.points).map(xy), X = P.map(p => p[0]), Y = P.map(p => p[1]), w = Math.max(20, (Math.max(...X) - Math.min(...X)) * 1.3), v = Math.max(20, (Math.max(...Y) - Math.min(...Y)) * 1.3);
  const V = { x: (Math.min(...X) + Math.max(...X)) / 2, y: (Math.min(...Y) + Math.max(...Y)) / 2, k: Math.min(svg.clientWidth / w, svg.clientHeight / v, K(16)) };
  const trace = () => {
    const l = svg.clientWidth, h = svg.clientHeight, Q = P.map(([x, y]) => [(x - V.x) * V.k + l / 2, (y - V.y) * V.k + h / 2]);
    if (!l) return;
    tuiles(svg.children[0], l, h, V);
    const rond = ([x, y], t, c = 'encre') => `<g transform="translate(${x} ${y})"><circle r="13" class="rond" fill="var(--${c})"/><text class="nb" y="5" text-anchor="middle">${t}</text></g>`;
    // Des endroits confondus à cette échelle ne font qu'un point, avec leur nombre
    const G = []; if (!d.chemin.length) for (const q of Q) { const g = G.find(g => Math.hypot(g.q[0] - q[0], g.q[1] - q[1]) < 24); g ? g.n++ : G.push({ q, n: 1, i: Q.indexOf(q) + 1 }); }
    svg.children[1].innerHTML = d.chemin.length ? `<path d="M${Q.map(q => q.map(n => n.toFixed(1)).join(' ')).join('L')}" fill="none" stroke="var(--fond)" stroke-width="8" stroke-linejoin="round"/><path d="M${Q.map(q => q.map(n => n.toFixed(1)).join(' ')).join('L')}" fill="none" stroke="var(--bleu)" stroke-width="4" stroke-linejoin="round"/>${rond(Q[0], 'D')}${rond(Q.at(-1), 'F', 'bleu')}` : G.map(g => rond(g.q, d.cumul ? g.n : g.i)).join('');
  };
  let a = null;
  svg.onpointerdown = e => { a = [e.clientX, e.clientY]; svg.setPointerCapture(e.pointerId); };
  svg.onpointermove = e => { if (!a) return; V.x -= (e.clientX - a[0]) / V.k; V.y -= (e.clientY - a[1]) / V.k; a = [e.clientX, e.clientY]; trace(); };
  svg.onpointerup = svg.onpointercancel = () => { a = null; };
  new ResizeObserver(trace).observe(svg);
  F = { cle, svg, V, trace }; trace();
}

export async function monte(S, esc) {
  const neuf = document.getElementById('carte');
  // L'élément est gardé d'un affichage à l'autre : le fond ne clignote pas
  if (elt && neuf && neuf !== elt) neuf.replaceWith(elt);
  if (!elt) {
    if (!neuf) return;
    elt = neuf; elt.innerHTML = '<path/><g id="fond"></g><g id="objets"></g>';
    const doigts = new Map(); let bouge = false;
    elt.onpointerdown = e => { if (!doigts.size) bouge = false; doigts.set(e.pointerId, [e.clientX, e.clientY]); };
    elt.onpointermove = e => {
      const a = doigts.get(e.pointerId); if (!a || !C) return;
      const dx = e.clientX - a[0], dy = e.clientY - a[1];
      if (!bouge && doigts.size < 2 && Math.hypot(dx, dy) < 6) return;
      if (!bouge) { bouge = true; elt.setPointerCapture(e.pointerId); }
      const autre = [...doigts].find(([id]) => id !== e.pointerId)?.[1];
      if (autre) zoome(Math.hypot(e.clientX - autre[0], e.clientY - autre[1]) / Math.max(1, Math.hypot(a[0] - autre[0], a[1] - autre[1])));
      const part = autre ? 2 : 1; C.x -= dx / part / C.k; C.y -= dy / part / C.k;
      doigts.set(e.pointerId, [e.clientX, e.clientY]); trace();
    };
    elt.onpointerup = elt.onpointercancel = e => { doigts.delete(e.pointerId); };
    new ResizeObserver(() => { if (elt.isConnected && elt.clientWidth) trace(); }).observe(elt);
  }
  const chemin = await contours();
  if (!elt.isConnected || !S.E) return;
  const [dessous, g, o] = elt.children;
  if (!dessous.getAttribute('d')) for (const [a, v] of Object.entries({ d: chemin, fill: 'var(--fond)', stroke: 'var(--trait)', 'stroke-width': 1.2, 'vector-effect': 'non-scaling-stroke' })) dessous.setAttribute(a, v);
  trace = () => {
    if (!S.E) return;
    if (!C) cadre(S, elt);
    const l = elt.clientWidth, h = elt.clientHeight;
    dessous.setAttribute('transform', `translate(${l / 2 - C.x * C.k} ${h / 2 - C.y * C.k}) scale(${C.k})`);
    tuiles(g, l, h, C); o.innerHTML = objets(S, esc, l, h);
  };
  trace();
}
