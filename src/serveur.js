import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ouvreBase } from './base.js';
import { comptes as creeComptes } from './comptes.js';
import { actions } from './actions.js';
import { etat, calendrier } from './etat.js';
import { facteur } from './sms.js';
import { Refus } from './refus.js';
import { NOM } from './marque.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url)), M = join(RACINE, 'node_modules');
const VENDEURS = {
  '/vendor/jsqr.js': join(M, 'jsqr/dist/jsQR.js'),
  '/vendor/qrcode.mjs': join(M, 'qrcode-generator/dist/qrcode.mjs'),
  '/vendor/archivo.woff2': join(M, '@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'),
  '/vendor/stencil.woff2': join(M, '@fontsource/saira-stencil-one/files/saira-stencil-one-latin-400-normal.woff2'),
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const TYPES_JSON = 'application/json; charset=utf-8';
const ENTETES = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
};

/** Les fichiers sont chargés une fois : seules ces adresses existent. */
function fichiers() {
  const F = new Map(), h = createHash('sha256');
  const ajoute = (url, chemin) => { const brut = readFileSync(chemin), corps = /\.(html|js|webmanifest)$/.test(url) && !url.startsWith('/vendor/') ? Buffer.from(String(brut).replaceAll('__NOM__', NOM)) : brut; h.update(url).update(corps); F.set(url, { corps, type: TYPES[extname(chemin)] }); };
  for (const f of readdirSync(join(RACINE, 'public')).sort()) ajoute('/' + f, join(RACINE, 'public', f));
  for (const [url, chemin] of Object.entries(VENDEURS)) ajoute(url, chemin);
  F.set('/', F.get('/index.html')); F.delete('/index.html');
  const sw = F.get('/sw.js'), coquille = [...F.keys()].filter(k => k !== '/sw.js');
  sw.corps = Buffer.from(String(sw.corps).replace('__VERSION__', h.digest('hex').slice(0, 16)).replace('__COQUILLE__', JSON.stringify(coquille)));
  return F;
}

async function corps(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Refus('Requête illisible.', 415);
  let s = 0; const L = [];
  for await (const m of req) { if ((s += m.length) > 65536) throw new Refus('Requête trop longue.', 413); L.push(m); }
  try { const o = JSON.parse(Buffer.concat(L)); if (o && typeof o === 'object') return o; } catch { /* refus ci-dessous */ }
  throw new Refus('Requête illisible.');
}

export function creeServeur(config) {
  const db = ouvreBase(config.base), C = creeComptes(db, config), agit = actions(db, C, config), envoie = facteur(db, config.sms), F = fichiers();
  const nomCookie = config.production ? '__Host-session' : 'session';
  const cookie = (jeton, duree) => `${nomCookie}=${jeton}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${duree}${config.production ? '; Secure' : ''}`;
  const jetonDe = req => (req.headers.cookie ?? '').split(/;\s*/).find(c => c.startsWith(nomCookie + '='))?.slice(nomCookie.length + 1);
  const ouvre = jeton => ({ corps: {}, cookie: cookie(jeton, 30 * 86400) });
  const connecte = req => { const u = C.utilisateur(jetonDe(req)); if (!u) throw new Refus('Reconnecte-toi.', 401); if (u.plateforme) throw new Refus('La vue de la plateforme n’est pas encore disponible.', 403); return u; };

  const ROUTES = {
    'GET /api/etat': req => ({ corps: etat(db, connecte(req)) }),
    'GET /api/calendrier': (req, url) => ({ corps: calendrier(db, connecte(req), { vol: Number(url.searchParams.get('vol')) || 0, sol: url.searchParams.get('sol') === 'rue' ? 'rue' : 'prive', loueur: url.searchParams.get('loueur') ?? '', commande: url.searchParams.get('commande') }) }),
    'POST /api/action': async req => { const u = connecte(req), r = agit(u, await corps(req)); envoie().catch(e => console.error('SMS', e)); return { corps: r }; },
    'POST /api/inscription': async (req, _, ip) => ouvre(await C.inscrit(await corps(req), ip)),
    'POST /api/connexion': async (req, _, ip) => ouvre(await C.connecte(await corps(req), ip)),
    'POST /api/lien': async (req, _, ip) => ({ corps: C.litLien(await corps(req), ip) }),
    'POST /api/lien/utiliser': async (req, _, ip) => ouvre(await C.utiliseLien(await corps(req), ip)),
    'POST /api/deconnexion': req => { C.deconnecte(jetonDe(req) ?? ''); return { corps: {}, cookie: cookie('', 0) }; },
    'GET /api/sante': () => ({ corps: { ok: true } }),
  };

  const serveur = http.createServer(async (req, res) => {
    const rend = (code, c, h = {}) => { res.writeHead(code, { ...ENTETES, ...h }); res.end(req.method === 'HEAD' ? undefined : c); };
    try {
      const url = new URL(req.url, 'http://local');
      if (!url.pathname.startsWith('/api/')) {
        const f = F.get(url.pathname);
        if (!f || !['GET', 'HEAD'].includes(req.method)) return rend(404, 'Introuvable', { 'content-type': 'text/plain; charset=utf-8' });
        return rend(200, f.corps, { 'content-type': f.type, 'cache-control': 'no-cache' });
      }
      const route = Object.hasOwn(ROUTES, req.method + ' ' + url.pathname) && ROUTES[req.method + ' ' + url.pathname];
      if (!route) throw new Refus('Adresse inconnue.', 404);
      if (req.method === 'POST' && req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) throw new Refus('Requête refusée.', 403);
      const ip = (config.proxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
      const r = await route(req, url, ip);
      rend(200, JSON.stringify(r.corps), { 'content-type': TYPES_JSON, 'cache-control': 'no-store', ...(r.cookie !== undefined ? { 'set-cookie': r.cookie } : {}) });
    } catch (e) {
      if (!(e instanceof Refus)) console.error(e);
      if (res.headersSent) return res.destroy();
      rend(e instanceof Refus ? e.code : 500, JSON.stringify({ erreur: e instanceof Refus ? e.message : 'L’appli a eu un problème. Recommence dans un instant.' }), { 'content-type': TYPES_JSON, 'cache-control': 'no-store' });
    }
  });
  const minuteur = setInterval(() => {
    envoie().catch(e => console.error('SMS', e));
    db.fait('DELETE FROM operations WHERE le<?', Date.now() - 60 * 864e5);
  }, 60e3).unref();
  serveur.on('close', () => { clearInterval(minuteur); db.ferme(); });
  return { serveur, db, comptes: C, agit, envoie };
}

/** Commission entre confrères, en %. Vide : pas encore fixée. */
function tauxDe(v) {
  if (!v) return null;
  const n = Number(v.replace(',', '.'));
  if (!(n >= 0 && n <= 100)) throw new Error('COMMISSION_CONFRERES : un pourcentage entre 0 et 100, ou rien.');
  return n;
}
export const configEnv = (e = process.env) => ({
  base: e.BASE || join(RACINE, 'donnees/uberwaste.db'), production: e.PRODUCTION === '1', proxy: e.PROXY === '1', codeInscription: e.CODE_INSCRIPTION || '',
  commission: tauxDe(e.COMMISSION_CONFRERES),
  sms: { cle: e.BREVO_CLE || '', expediteur: e.SMS_EXPEDITEUR || NOM },
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { serveur } = creeServeur(configEnv()), port = Number(process.env.PORT) || 3000, hote = process.env.HOST || '127.0.0.1';
  serveur.listen(port, hote, () => console.log(`${NOM} : http://${hote}:${port}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { serveur.close(() => process.exit(0)); serveur.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
}
