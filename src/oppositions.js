// Une entreprise peut refuser, dans la base officielle des entreprises, que ses données servent à la démarcher (article R.123-320 du code de commerce).
// oppose vaut 1 si elle refuse, 0 sinon, et NULL si la base ne répond pas à la question. Sans ligne ou avec NULL, l'appli affiche « non vérifié ».
export const API = 'https://recherche-entreprises.api.gouv.fr/search';
const VALABLE = 30 * 864e5;

export const opposee = (db, siren) => db.un('SELECT oppose FROM oppositions WHERE siren=?', siren)?.oppose === 1;
/** true : on peut la démarcher. false : elle s'y oppose. null : non vérifié. */
export const accord = o => (o === null || o === undefined ? null : o === 0);

export function noteOpposition(db, siren, oppose, t) {
  db.transaction(() => {
    db.fait('INSERT INTO oppositions VALUES (?,?,?) ON CONFLICT (siren) DO UPDATE SET oppose=excluded.oppose, verifie=excluded.verifie', siren, oppose === null ? null : oppose ? 1 : 0, t);
    if (oppose) ecarte(db);
  });
}
/** Retire ce qu'on ne doit pas démarcher. Ce qui a déjà un suivi reste, avec un avertissement. */
export function ecarte(db) {
  db.fait("DELETE FROM prospects WHERE statut='contacter' AND siren IN (SELECT siren FROM oppositions WHERE oppose=1)");
  db.fait('DELETE FROM chantiers WHERE siren IN (SELECT siren FROM oppositions WHERE oppose=1) AND NOT EXISTS (SELECT 1 FROM pistes p WHERE p.chantier=chantiers.ref)');
}

/** Interroge la base officielle, au plus 5 fois par seconde. On peut l'arrêter et la relancer : elle reprend où elle en était. */
export async function verifieOppositions(db, { requete = fetch, pause = 200, max = Infinity, seulement, dit = () => {} } = {}) {
  const attends = ms => new Promise(o => setTimeout(o, ms)), bilan = { verifiees: 0, opposees: 0, inconnues: 0 };
  const L = db.tous(`SELECT siren FROM (SELECT siren FROM prospects${seulement === 'prospects' ? '' : ' UNION SELECT siren FROM chantiers'}) WHERE siren NOT IN (SELECT siren FROM oppositions WHERE verifie>?)`, Date.now() - VALABLE).slice(0, max);
  let suivant = 0, echecs = 0, depart = Date.now(), arret = null;
  // Un départ toutes les 200 ms, partagé entre les quatre files. Après un échec, toutes attendent.
  const tour = async () => { depart = Math.max(Date.now(), depart + pause); await attends(depart - Date.now()); };
  const file = async () => {
    while (suivant < L.length && !arret) {
      const { siren } = L[suivant++];
      for (;;) {
        await tour();
        if (arret) return;
        let e = null, r = null;
        try { r = await requete(`${API}?q=${siren}&per_page=1`, { signal: AbortSignal.timeout(15e3) }); if (r.ok) e = await r.json(); } catch { /* réessayé ci-dessous */ }
        if (e) {
          const x = e.results?.find(x => x.siren === siren), o = !x ? null : x.statut_diffusion && x.statut_diffusion !== 'O' ? true : typeof x.opposition_diffusion_commerciale === 'boolean' ? x.opposition_diffusion_commerciale : null;
          noteOpposition(db, siren, o, Date.now());
          echecs = 0; bilan.verifiees++; if (o) bilan.opposees++; if (o === null) bilan.inconnues++;
          if (bilan.verifiees % 500 === 0) dit(`${bilan.verifiees} sur ${L.length}…`);
          break;
        }
        if (++echecs > 8) { arret = new Error(`La base des entreprises ne répond pas. ${bilan.verifiees} entreprises vérifiées, relance plus tard pour la suite.`); return; }
        if (pause) depart = Date.now() + 1000 * Math.min(60, Number(r?.headers.get('retry-after')) || echecs * 2);
      }
    }
  };
  await Promise.all([file(), file(), file(), file()]);
  if (arret) throw arret;
  return bilan;
}
