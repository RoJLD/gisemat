import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { jourDe } from './metier.js';

/** Une copie de la base par jour, à côté d'elle. On garde les 7 dernières. */
export function sauvegarde(db, base, t = Date.now()) {
  if (base === ':memory:') return null;
  const dossier = join(dirname(base), 'sauvegardes'), nom = basename(base, '.db'), cible = join(dossier, `${nom}-${jourDe(t)}.db`);
  if (existsSync(cible)) return cible;
  mkdirSync(dossier, { recursive: true });
  const brouillon = cible + '.tmp';
  rmSync(brouillon, { force: true }); db.copie(brouillon); renameSync(brouillon, cible);
  const copies = readdirSync(dossier).filter(f => f.startsWith(nom + '-') && /-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  for (const f of copies.slice(0, -7)) rmSync(join(dossier, f));
  return cible;
}
