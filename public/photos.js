// Les photos attendent sur le téléphone jusqu'à leur envoi, même si l'appli est fermée.
import { envoieFichier, passager } from './reseau.js';

let base;
const ouvre = () => (base ??= new Promise((ok, non) => {
  const r = indexedDB.open('uw-photos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => { base = null; non(r.error); };
}));
const fais = async (mode, f) => { const db = await ouvre(); return new Promise((ok, non) => { const t = db.transaction('photos', mode), r = f(t.objectStore('photos')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => non(t.error); }); };

/** Réduite à 1280 px et réenregistrée : la position GPS de la photo disparaît. */
async function reduit(fichier) {
  const i = await createImageBitmap(fichier), k = Math.min(1, 1280 / Math.max(i.width, i.height)), t = document.createElement('canvas');
  t.width = Math.round(i.width * k); t.height = Math.round(i.height * k); t.getContext('2d').drawImage(i, 0, 0, t.width, t.height); i.close();
  return new Promise((ok, non) => t.toBlob(b => (b ? ok(b) : non(new Error())), 'image/jpeg', 0.75));
}
/** La photo d'une annonce part tout de suite : elle se dépose au bureau, avec du réseau. */
export async function envoieLot(id, fichier) {
  let image; try { image = await reduit(fichier); } catch { throw new Error('Cette image ne s’ouvre pas. Choisis-en une autre.'); }
  await envoieFichier('/api/photo-lot?' + new URLSearchParams({ id }), image);
}
/** Renvoie le numéro de la photo, connu avant son envoi. */
export async function garde(utilisateur, commande, moment, fichier) {
  const id = crypto.randomUUID();
  let image; try { image = await reduit(fichier); } catch { throw new Error('Cette image ne s’ouvre pas. Reprends la photo.'); }
  try { await fais('readwrite', s => s.put({ id, utilisateur, commande, moment, le: Date.now(), image })); } catch { throw new Error('Plus de place sur ce téléphone pour garder la photo.'); }
  return id;
}
export const enAttente = async utilisateur => { try { return (await fais('readonly', s => s.getAll())).filter(p => p.utilisateur === utilisateur).sort((a, b) => a.le - b.le); } catch { return []; } };
/** Renvoie les raisons des photos refusées. S'arrête à la première coupure. */
export const envoie = utilisateur => navigator.locks.request('uw-photos', async () => {
  const refus = [];
  for (const { id, commande, moment, le, image } of await enAttente(utilisateur)) {
    try { await envoieFichier('/api/photo?' + new URLSearchParams({ id, commande, moment, le, utilisateur }), image); } catch (e) { if (passager(e)) return refus; refus.push(e.message); }
    await fais('readwrite', s => s.delete(id));
  }
  return refus;
});
