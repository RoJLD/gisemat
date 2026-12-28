import { droitsDe } from './droits.js';
import { reglagesDe } from './actions.js';
import { VOLUMES, total } from './metier.js';
import { Refus } from './refus.js';
import { JOURS_MOIS } from '../public/calcul-achat.js';

const JOUR = 864e5, FENETRE = 90, ASSEZ_JOURS = 14, ASSEZ_CYCLES = 3;
const moyenne = L => (L.length ? L.reduce((a, b) => a + b, 0) / L.length : null);
const arrondi = (n, d = 1) => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d);

/** Ce que l'activité des 90 derniers jours dit déjà. null : pas assez de recul, la personne tape sa valeur. */
export function mesures(db, u, t = Date.now()) {
  if (u.role !== 'loueur' || droitsDe(u).finances < 1) throw new Refus('Tu n’as pas le droit de voir les chiffres de l’entreprise.', 403);
  const org = u.organisation, r = reglagesDe(db, org);
  // Le travail fait par ce loueur, y compris pour un confrère : ce sont ses bennes et ses camions qui tournent.
  // Une benne reprise du tableur a été posée avant l'appli : on ne connaît pas l'activité de cette époque.
  const premiere = db.un("SELECT min(poseLe) AS le FROM commandes WHERE coalesce(confieA, prestataire)=? AND source<>'Import'", org).le;
  const jours = premiere === null ? 0 : Math.min(FENETRE, Math.floor((t - premiere) / JOUR)), debut = t - FENETRE * JOUR, parMois = n => (jours < ASSEZ_JOURS ? null : arrondi(n / jours * JOURS_MOIS));
  const poses = db.tous("SELECT vol, echangeDe FROM commandes WHERE coalesce(confieA, prestataire)=? AND poseLe>=? AND source<>'Import'", org, debut);
  const pesees = db.tous("SELECT * FROM commandes WHERE coalesce(confieA, prestataire)=? AND statut='terminee' AND poseLe IS NOT NULL AND peseLe>=?", org, debut);
  const manquees = db.tous("SELECT vol FROM commandes WHERE prestataire=? AND cree>=? AND (statut='refusee' OR confieA IS NOT NULL)", org, debut);
  const parc = db.tous("SELECT vol FROM bennes WHERE prestataire=? AND etat<>'retiree'", org);
  return {
    jours, assez: jours >= ASSEZ_JOURS, camions: r.camions, arretsJour: r.arretsJour, rotations: parMois(poses.length),
    // Une pose et un enlèvement, sauf si la vide remplace la pleine au même arrêt.
    arretsRot: poses.length ? arrondi(2 - poses.filter(c => c.echangeDe).length / poses.length, 2) : 2,
    tailles: VOLUMES.map(vol => {
      const de = L => L.filter(x => x.vol === vol), P = de(pesees), prix = P.filter(c => c.prestataire === org && !c.confieA).map(total);
      return {
        vol, bennes: de(parc).length, rotations: parMois(de(poses).length), manquees: parMois(de(manquees).length),
        // Un jour de plus entre deux chantiers : une benne rentrée repart au plus tôt le lendemain.
        rotBenne: P.length < ASSEZ_CYCLES ? null : arrondi(JOURS_MOIS / (moyenne(P.map(c => (c.peseLe - c.poseLe) / JOUR)) + 1), 2),
        prix: prix.length < ASSEZ_CYCLES ? null : Math.round(moyenne(prix)),
      };
    }),
  };
}
