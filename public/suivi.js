// Position du camion, seulement entre « Démarrer » et « Arrêter ». Une appli web ne la reçoit que si elle reste ouverte à l'écran.
import { appel } from './reseau.js';
const CLE = 'uw-suivi', RYTHME = 15000;
let montre = null, verrou = null, envoye = 0, actuelle = null;

const garde = v => { try { v ? localStorage.setItem(CLE, v) : localStorage.removeItem(CLE); } catch { /* stockage bloqué */ } };
export const actif = () => montre !== null;
/** Ce téléphone suivait-il cette personne avant la fermeture de l'appli ? */
export const aReprendre = utilisateur => { try { return localStorage.getItem(CLE) === utilisateur; } catch { return false; } };
/** Position récente et précise, pour noter l'endroit d'une pose. */
export const ici = () => (actuelle && Date.now() - actuelle.le < 60000 && actuelle.precision <= 100 ? { lat: actuelle.lat, lon: actuelle.lon, precision: actuelle.precision } : undefined);
async function veille() { if (!actif() || document.visibilityState !== 'visible') return; try { verrou = await navigator.wakeLock?.request('screen'); } catch { /* batterie faible : l'écran peut s'éteindre */ } }
document.addEventListener('visibilitychange', veille);

/** fini(message) : le suivi s'est arrêté sans que la personne le demande. */
export function demarre(utilisateur, fini) {
  if (actif()) return;
  garde(utilisateur);
  montre = navigator.geolocation.watchPosition(async ({ coords: c, timestamp }) => {
    actuelle = { lat: c.latitude, lon: c.longitude, precision: Math.round(c.accuracy), le: Math.round(timestamp) };
    if (Date.now() - envoye < RYTHME) return;
    envoye = Date.now();
    try { await appel('POST', '/api/position', actuelle); } catch (e) { if ([401, 409].includes(e.code) && actif()) { arrete(); fini('Le suivi est arrêté.'); } }
  }, e => { if (e.code === 1) { arrete(); fini('Ton téléphone refuse la position. Autorise-la dans les réglages du navigateur.'); } }, { enableHighAccuracy: true, maximumAge: 5000 });
  veille();
}
export function arrete() { if (actif()) navigator.geolocation.clearWatch(montre); montre = null; actuelle = null; envoye = 0; garde(''); verrou?.release().catch(() => {}); verrou = null; }
