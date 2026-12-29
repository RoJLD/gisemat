import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ouvreBase } from './base.js';
import { adresseDe } from './adresse.js';
import { comptes as creeComptes } from './comptes.js';
import { actions } from './actions.js';
import { etat, calendrier } from './etat.js';
import { facteur } from './sms.js';
import { identites } from './identite.js';
import { creeBascule } from './bascule.js';
import { creeDocuments } from './documents.js';
import { creeHistorique, onglets } from './historique.js';
import { creePhotos } from './photos.js';
import { creeSignatures } from './signatures.js';
import { creePositions, arrete } from './positions.js';
import { geocodeur, GEOCODEUR } from './lieux.js';
import { pistes } from './pistes.js';
import { ventes } from './ventes.js';
import { marche, creePhotosLots } from './marche.js';
import { mesures } from './achat.js';
import { cibles, creeCibles } from './cibles.js';
import { facturation } from './facturation.js';
import { prospects } from './prospects.js';
import { sauvegarde } from './sauvegarde.js';
import { bilan } from './bilan.js';
import { registre } from './registre.js';
import { creeSignalements } from './signalements.js';
import { Refus } from './refus.js';
import { NOM, DOSSIER, habille } from './marque.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url)), M = join(RACINE, 'node_modules');
const VENDEURS = {
  '/vendor/jsqr.js': join(M, 'jsqr/dist/jsQR.js'),
  '/vendor/qrcode.mjs': join(M, 'qrcode-generator/dist/qrcode.mjs'),
  '/vendor/archivo.woff2': join(M, '@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'),
  '/vendor/stencil.woff2': join(M, '@fontsource/saira-stencil-one/files/saira-stencil-one-latin-400-normal.woff2'),
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const TYPES_JSON = 'application/json; charset=utf-8';
const ENTETES = {
  'content-security-policy': "default-src 'self'; img-src 'self' data: https://data.geopf.fr; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', 'permissions-policy': 'camera=(self), microphone=(), geolocation=(self)',
};

/** Les fichiers sont chargés une fois : seules ces adresses existent. */
function fichiers() {
  const F = new Map(), h = createHash('sha256');
  const ajoute = (url, chemin) => { const brut = readFileSync(chemin), corps = /\.(html|css|js|webmanifest)$/.test(url) && !url.startsWith('/vendor/') ? Buffer.from(habille(String(brut))) : brut; h.update(url).update(corps); F.set(url, { corps, type: TYPES[extname(chemin)] }); };
  for (const f of readdirSync(join(RACINE, 'public')).sort()) ajoute('/' + f, join(RACINE, 'public', f));
  for (const f of readdirSync(DOSSIER).sort()) if (f !== 'marque.json') ajoute('/' + f, fileURLToPath(new URL(f, DOSSIER)));
  for (const [url, chemin] of Object.entries(VENDEURS)) ajoute(url, chemin);
  F.set('/', F.get('/index.html')); F.delete('/index.html');
  F.set('/benne', F.get('/benne.html')); F.delete('/benne.html');
  const sw = F.get('/sw.js'), coquille = [...F.keys()].filter(k => k !== '/sw.js');
  sw.corps = Buffer.from(String(sw.corps).replace('__VERSION__', h.digest('hex').slice(0, 16)).replace('__COQUILLE__', JSON.stringify(coquille)));
  return F;
}

// Un parc entier peut arriver d'un coup depuis un tableur.
const ACTION_MAX = 1048576;
async function octets(req, max) {
  let s = 0; const L = [];
  for await (const m of req) { if ((s += m.length) > max) throw new Refus(max > 65536 ? `Ce fichier dépasse ${max / 1048576} Mo.` : 'Requête trop longue.', 413); L.push(m); }
  return Buffer.concat(L);
}
async function corps(req, max = 65536) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Refus('Requête illisible.', 415);
  try { const o = JSON.parse(await octets(req, max)); if (o && typeof o === 'object') return o; } catch { /* refus ci-dessous */ }
  throw new Refus('Requête illisible.');
}

export function creeServeur(config) {
  const db = ouvreBase(config.base), I = identites(db), C = creeComptes(db, config, I), B = creeBascule(db), D = creeDocuments(db), P = creePhotos(db), G = creeSignatures(db), L = creePhotosLots(db), S = creeSignalements(db, C.limite), H = creeHistorique(db), T = creePositions(db), X = creeCibles(db, config.registres), agit = actions(db, C, B, T, I), situeAdresses = geocodeur(db, config.geocodage ?? {}), envoie = facteur(db, config.sms), F = fichiers();
  const nomCookie = config.production ? '__Host-session' : 'session';
  const cookie = (jeton, duree) => `${nomCookie}=${jeton}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${duree}${config.production ? '; Secure' : ''}`;
  const jetonDe = req => (req.headers.cookie ?? '').split(/;\s*/).find(c => c.startsWith(nomCookie + '='))?.slice(nomCookie.length + 1);
  const ouvre = jeton => ({ corps: {}, cookie: cookie(jeton, 30 * 86400) });
  const connecte = req => { const u = C.utilisateur(jetonDe(req)); if (!u) throw new Refus('Reconnecte-toi.', 401); return u; };

  /** Un téléphone partagé garde les actions de chacun : celles d'une personne ne partent jamais sous le nom d'une autre. */
  const memePersonne = (u, id) => { if (id != null && id !== u.id) throw new Refus('Un autre compte est ouvert sur cet appareil. Reconnecte-toi.', 401); return u; };

  const ROUTES = {
    'GET /api/etat': req => { const u = connecte(req); return { corps: { ...etat(db, u), historique: onglets(u) } }; },
    'GET /api/historique': (req, url) => ({ corps: H.liste(connecte(req), { type: url.searchParams.get('type'), q: url.searchParams.get('q') ?? '', n: Number(url.searchParams.get('n')) }) }),
    'GET /api/fiche': (req, url) => ({ corps: H.fiche(connecte(req), { type: url.searchParams.get('type'), id: url.searchParams.get('id') }) }),
    'GET /api/bilan': (req, url) => ({ corps: bilan(db, connecte(req), Object.fromEntries(['periode', 'chantier', 'client'].map(k => [k, url.searchParams.get(k)]))) }),
    'GET /api/registre': (req, url) => ({ corps: registre(db, connecte(req), { type: url.searchParams.get('type'), periode: url.searchParams.get('periode') }) }),
    'GET /api/mes-trajets': req => ({ corps: H.mesTrajets(connecte(req)) }),
    // Ouvrir un trajet laisse une trace pour le chauffeur : ce n'est donc pas une simple lecture.
    'POST /api/trajet': async req => { connecte(req); const o = await corps(req), u = connecte(req); return { corps: o.suivi ? H.trajet(u, o) : H.transport(u, { benne: o.benne, jour: String(o.jour) }) }; },
    'GET /api/calendrier': (req, url) => ({ corps: calendrier(db, connecte(req), { vol: Number(url.searchParams.get('vol')) || 0, sol: url.searchParams.get('sol') === 'rue' ? 'rue' : 'prive', loueur: url.searchParams.get('loueur') ?? '', commande: url.searchParams.get('commande') }) }),
    'GET /api/pistes': (req, url) => ({ corps: pistes(db, connecte(req), { vue: url.searchParams.get('vue'), n: url.searchParams.get('n') }) }),
    'GET /api/achat': req => ({ corps: mesures(db, connecte(req)) }),
    'GET /api/facturation': (req, url) => ({ corps: facturation(db, connecte(req), { mois: url.searchParams.get('mois') }) }),
    'GET /api/ventes': (req, url) => ({ corps: ventes(db, connecte(req), { vue: url.searchParams.get('vue'), n: url.searchParams.get('n'), rayon: url.searchParams.get('rayon') }) }),
    'GET /api/marche': (req, url) => ({ corps: marche(db, connecte(req), { vue: url.searchParams.get('vue'), quoi: url.searchParams.get('quoi') }) }),
    'POST /api/photo-lot': async (req, url) => { connecte(req); const c = await octets(req, 3 * 1024 * 1024); return { corps: L.depose(connecte(req), url.searchParams.get('id'), c) }; },
    'GET /api/photo-lot': (req, url) => ({ fichier: L.lit(connecte(req), url.searchParams.get('id')) }),
    'GET /api/cibles': req => ({ corps: cibles(db, connecte(req)) }),
    // Le compte est relu après la recherche : il a pu être fermé pendant ce temps.
    'POST /api/cible': async req => { X.verifie(connecte(req)); const o = await corps(req); return { corps: await X.cherche(connecte(req), o, () => connecte(req)) }; },
    'GET /api/prospects': (req, url) => ({ corps: prospects(db, connecte(req), { vue: url.searchParams.get('vue'), region: url.searchParams.get('region'), n: url.searchParams.get('n') }) }),
    'POST /api/action': async req => {
      connecte(req);
      // Le compte est relu après l'envoi : il a pu être fermé pendant ce temps.
      const o = await corps(req, ACTION_MAX), r = agit(memePersonne(connecte(req), o.utilisateur), o);
      situeAdresses(); envoie().catch(e => console.error('SMS', e)); return { corps: r }; },
    'GET /api/bascule': req => { const u = connecte(req); return { corps: B.montre(u) }; },
    // Appelée par le boîtier de la bascule, avec sa clé et sans compte
    'POST /api/bascule': async req => ({ corps: B.recoit(req.headers.authorization, await corps(req)) }),
    // Appelée par le serveur du fabricant de traceurs, avec la clé du loueur
    'POST /api/traceurs': async req => ({ corps: T.recoit(req.headers.authorization, await corps(req)) }),
    'POST /api/position': async req => { connecte(req); const o = await corps(req); return { corps: T.camion(connecte(req), o) }; },
    'POST /api/document': async (req, url) => { const u = connecte(req); D.droit(u); return { corps: D.depose(u, url.searchParams, await octets(req, 10 * 1024 * 1024)) }; },
    'GET /api/document': (req, url) => ({ fichier: D.lit(connecte(req), url.searchParams.get('id')) }),
    'POST /api/photo': async (req, url) => { const u = memePersonne(connecte(req), url.searchParams.get('utilisateur')); return { corps: P.depose(u, url.searchParams, await octets(req, 3 * 1024 * 1024)) }; },
    'GET /api/photo': (req, url) => ({ fichier: P.lit(connecte(req), url.searchParams.get('id')) }),
    'GET /api/signature': (req, url) => ({ corps: G.lit(connecte(req), url.searchParams.get('commande'), url.searchParams.get('moment')) }),
    'POST /api/inscription': async (req, _, ip) => ouvre(await C.inscrit(await corps(req), ip)),
    'POST /api/connexion': async (req, _, ip) => ouvre(await C.connecte(await corps(req), ip)),
    'POST /api/lien': async (req, _, ip) => ({ corps: C.litLien(await corps(req), ip) }),
    'POST /api/lien/utiliser': async (req, _, ip) => ouvre(await C.utiliseLien(await corps(req), ip)),
    'POST /api/reprise': async req => { connecte(req); const o = await corps(req); return ouvre(await C.reprend(jetonDe(req), o)); },
    'POST /api/role': async req => { const u = connecte(req), { role } = await corps(req); C.prendRole(jetonDe(req), role); arrete(db, u.id, Date.now()); return { corps: {} }; },
    'POST /api/mot-de-passe': async req => { connecte(req); const o = await corps(req); return ouvre(await C.changeMdp(jetonDe(req), o)); },
    'POST /api/deconnexion': req => { const u = C.utilisateur(jetonDe(req)); if (u) arrete(db, u.id, Date.now()); C.deconnecte(jetonDe(req) ?? ''); return { corps: {}, cookie: cookie('', 0) }; },
    // Ouvert à tous : c'est l'étiquette de la benne qui y mène.
    'POST /api/benne': async (req, _, ip) => ({ corps: S.recoit(await corps(req, 2048), ip) }),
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
      const r = await route(req, url, adresseDe(req, config));
      if (r.fichier) return rend(200, r.fichier.contenu, { 'content-type': r.fichier.mime, 'content-disposition': `${r.fichier.montre ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(r.fichier.nom)}`, 'cache-control': r.fichier.montre ? 'private, max-age=3600' : 'no-store', 'content-security-policy': "sandbox; default-src 'none'" });
      rend(200, JSON.stringify(r.corps), { 'content-type': TYPES_JSON, 'cache-control': 'no-store', ...(r.cookie !== undefined ? { 'set-cookie': r.cookie } : {}) });
    } catch (e) {
      if (!(e instanceof Refus)) console.error(e);
      if (res.headersSent) return res.destroy();
      rend(e instanceof Refus ? e.code : 500, JSON.stringify({ erreur: e instanceof Refus ? e.message : 'L’appli a eu un problème. Recommence dans un instant.' }), { 'content-type': TYPES_JSON, 'cache-control': 'no-store' });
    }
  });
  const garde = () => { try { sauvegarde(db, config.base); } catch (e) { console.error('Sauvegarde', e); } };
  garde(); T.purge(); situeAdresses();
  const minuteur = setInterval(() => {
    garde();
    T.purge(); S.purge(); situeAdresses();
    try { agit.sertFiles(); } catch (e) { console.error('File d’attente', e); }
    envoie().catch(e => console.error('SMS', e));
    db.fait('DELETE FROM operations WHERE le<?', Date.now() - 60 * 864e5);
  }, 60e3).unref();
  serveur.on('close', () => { clearInterval(minuteur); db.ferme(); });
  return { serveur, db, comptes: C, agit, envoie, positions: T, situeAdresses, routes: Object.keys(ROUTES) };
}

export const configEnv = (e = process.env) => ({
  base: e.BASE || join(RACINE, 'donnees/uberwaste.db'), production: e.PRODUCTION === '1', proxy: e.PROXY === '1', enteteIp: (e.IP_ENTETE || '').toLowerCase(), codeInscription: e.CODE_INSCRIPTION || '',
  geocodage: { url: e.GEOCODAGE === '0' ? '' : GEOCODEUR },
  registres: { actif: e.REGISTRES !== '0' },
  sms: { cle: e.BREVO_CLE || '', expediteur: e.SMS_EXPEDITEUR || NOM },
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { serveur } = creeServeur(configEnv()), port = Number(process.env.PORT) || 3000, hote = process.env.HOST || '127.0.0.1';
  serveur.listen(port, hote, () => console.log(`${NOM} : http://${hote}:${port}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { serveur.close(() => process.exit(0)); serveur.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
}
