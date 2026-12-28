// Lit l'étiquette d'une benne avec l'appareil photo, sans réseau.
import { litEtiquette } from './etiquette.js';

let jsqr;
const chargeJsqr = () => (jsqr ??= new Promise((ok, non) => {
  const s = document.createElement('script');
  s.src = '/vendor/jsqr.js'; s.onload = () => ok(window.jsQR); s.onerror = () => { jsqr = null; s.remove(); non(new Error('lecteur')); };
  document.head.append(s);
}));
async function lecteur() {
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats().catch(() => [])).includes('qr_code')) {
    const d = new BarcodeDetector({ formats: ['qr_code'] });
    return async t => (await d.detect(t))[0]?.rawValue;
  }
  const lit = await chargeJsqr();
  return async t => { const i = t.getContext('2d').getImageData(0, 0, t.width, t.height); return lit(i.data, i.width, i.height)?.data; };
}

/** Appelle trouve(numéro) à la première étiquette lue. Renvoie une fonction qui éteint l'appareil photo. */
export async function scanne(video, trouve, dit) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('L’appareil photo demande une adresse en https. Tape le numéro.');
  let flux, actif = true;
  try { flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); } catch { throw new Error('L’appareil photo est bloqué. Autorise-le dans ton navigateur, ou tape le numéro.'); }
  const arrete = () => { actif = false; flux.getTracks().forEach(p => p.stop()); };
  if (!video.isConnected) { arrete(); return arrete; }
  try {
    const lit = await lecteur(), t = document.createElement('canvas');
    t.getContext('2d', { willReadFrequently: true });
    video.srcObject = flux; await video.play();
    const boucle = async () => {
      if (!actif) return;
      if (video.videoWidth) {
        const k = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        t.width = video.videoWidth * k; t.height = video.videoHeight * k; t.getContext('2d').drawImage(video, 0, 0, t.width, t.height);
        const s = await lit(t).catch(() => null);
        if (!actif) return;
        const e = litEtiquette(s);
        if (e) { arrete(); trouve(e.num); return; }
        if (s) dit('Ce code n’est pas une étiquette de benne.');
      }
      setTimeout(boucle, 150);
    };
    boucle();
  } catch (e) { arrete(); throw e.message === 'lecteur' ? new Error('Le lecteur n’est pas encore sur ce téléphone. Tape le numéro.') : e; }
  return arrete;
}
