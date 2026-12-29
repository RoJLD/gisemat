// Trie une PR, puis décide après la revue. Lancé depuis main, jamais depuis la PR. Dans le doute, rien ne fusionne.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MARQUE = '<!-- revue-automatique -->';
export const ZONES = ['acces', 'argent', 'donnees', 'ligne'];

/** Les zones touchées d'après la liste de fichiers, avec ces fichiers. */
export function zonesDe(regle, fichiers) {
  const r = {};
  for (const [z, { fichiers: liste }] of Object.entries(regle.zones)) {
    const vus = fichiers.filter(f => liste.some(l => l.endsWith('/') ? f.startsWith(l) : f === l));
    if (vus.length) r[z] = vus;
  }
  // Un fichier du serveur que personne n'a encore classé demande un accord.
  const connus = [...Object.values(regle.zones).flatMap(z => z.fichiers), ...regle.libres], inconnus = fichiers.filter(f => f.startsWith('src/') && !connus.includes(f));
  if (inconnus.length) r.inconnu = inconnus;
  return r;
}

/** La réponse de Claude, ou null si elle est absente, incomplète ou mal formée. */
export function lisRevue(texte) {
  let v;
  try { v = JSON.parse(texte); } catch { return null; }
  const defauts = l => Array.isArray(l) && l.every(d => typeof d?.fichier === 'string' && Number.isInteger(d.ligne) && typeof d.titre === 'string' && typeof d.scenario === 'string');
  const suppositions = l => Array.isArray(l) && l.every(s => typeof s?.avant === 'string' && typeof s.maintenant === 'string' && Array.isArray(s.endroits) && s.endroits.every(e => typeof e === 'string'));
  const bon = v && v.complet === true && suppositions(v.suppositions) && typeof v.resume === 'string' && defauts(v.graves) && defauts(v.autres)
    && ZONES.every(z => typeof v.zones?.[z]?.touche === 'boolean' && typeof v.zones[z].raison === 'string');
  return bon ? v : null;
}

/** Ce qui empêche la fusion. Les accords sont à part : la PR est saine, mais Robin décide. */
export function decide(regle, { pr, sha, retard, tests, zones, revue }) {
  const blocages = [], accords = [];
  if (pr.state !== 'open') blocages.push('la PR est fermée');
  if (pr.draft) blocages.push('la PR est un brouillon');
  if (pr.head.sha !== sha) blocages.push('un nouvel envoi est arrivé depuis la revue');
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) blocages.push('la PR vient d’une copie du dépôt');
  if (!regle.auteurs.includes(pr.user.login)) blocages.push('l’auteur n’est pas dans la liste');
  if (pr.base.ref !== 'main') blocages.push(`elle s’appuie sur \`${pr.base.ref}\`, à fusionner avant`);
  else if (retard !== 0) blocages.push('la branche n’est pas à jour avec main');
  // Le dernier passage de chaque test compte, et tous doivent être là.
  for (const nom of regle.tests) {
    const t = tests.filter(x => x.name === nom && x.app?.slug === 'github-actions').sort((a, b) => b.id - a.id)[0];
    if (t?.conclusion !== 'success') blocages.push(`le test « ${nom} » n’est pas vert`);
  }
  if (!revue) blocages.push('la revue n’a pas donné de réponse complète');
  else if (revue.graves.length) blocages.push(`la revue a trouvé ${revue.graves.length} défaut${revue.graves.length > 1 ? 's' : ''} grave${revue.graves.length > 1 ? 's' : ''}`);
  for (const z of [...ZONES, 'inconnu']) if (regle.accord.includes(z) && (zones[z] || revue?.zones[z]?.touche)) accords.push(z);
  return { blocages, accords, fusionne: !blocages.length && !accords.length };
}

/** Un texte écrit par Claude, rendu inoffensif dans un commentaire public. */
export const propre = (t, max = 1200) => t.replace(/sk-ant-[\w-]+/g, '[clé masquée]').replace(/[<>]/g, c => c === '<' ? '&lt;' : '&gt;')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\//g, '').replace(/@/g, '@\u200b').replace(/\s+/g, ' ').trim().slice(0, max);

function details(revue) {
  const l = ['', propre(revue.resume)];
  for (const [titre, liste] of [['Graves', revue.graves], ['Mineurs', revue.autres]])
    if (liste.length) l.push('', `**${titre}**`, ...liste.slice(0, 15).map(x => `- \`${propre(x.fichier, 150).replace(/`/g, '')}:${x.ligne}\` **${propre(x.titre, 200)}** : ${propre(x.scenario)}`));
  if (revue.suppositions.length) l.push('', '**Ce qui n’est plus vrai ailleurs dans le code**', ...revue.suppositions.slice(0, 10).map(s => `- ${propre(s.avant, 300)} Maintenant : ${propre(s.maintenant, 300)} Vérifié : ${propre(s.endroits.join(', '), 500) || 'aucun endroit'}.`));
  return l;
}

/** Un défaut déjà connu, rejoué : la revue l'aurait-elle signalé ? */
export function essai(cas, revue) {
  const vu = !!revue?.graves.some(d => cas.fichiers.includes(d.fichier.replace(/^(\.\/)?code\//, '')));
  return { vu, texte: [`## ${cas.nom}`, '', !revue ? '**Revue incomplète.**' : vu ? '**Un défaut grave est signalé au bon endroit.** À lire pour confirmer que c’est le bon.' : '**Le défaut connu n’est pas signalé.**', ...(revue ? details(revue) : [])].join('\n') };
}

export function commentaire(regle, d, { sha, zones, revue }, fusion) {
  const l = [MARQUE];
  l.push(fusion === 'faite' ? '**Fusionnée automatiquement.** Tests verts, rien de grave à la revue.'
    : fusion ? `**Fusion automatique refusée par GitHub** : ${propre(fusion, 300)}`
    : d.fusionne ? '**Cette PR aurait été fusionnée seule.** La règle est encore à l’essai : rien n’a été fait.'
    : d.blocages.length ? `**Pas de fusion automatique** : ${d.blocages.join(' ; ')}.`
    : '**Rien de grave, mais l’accord de Robin est nécessaire.**');
  if (d.accords.length) l.push('', 'Accord demandé pour :', ...d.accords.map(z => `- **${regle.zones[z].nom}** : ${zones[z] ? zones[z].map(f => `\`${f.replace(/[`\n]/g, '')}\``).join(', ') : propre(revue.zones[z].raison, 300)}`));
  if (revue) l.push(...details(revue));
  l.push('', `Revue de ${sha.slice(0, 7)} par Claude. Elle peut manquer un défaut.`, '', '---', '_Generated by [Claude Code](https://claude.ai/code)_');
  return l.join('\n');
}

const { GITHUB_REPOSITORY: depot, GITHUB_TOKEN: jeton, SHA: sha, BRANCHE: branche } = process.env;
async function api(chemin, method = 'GET', corps) {
  const r = await fetch(`https://api.github.com/repos/${depot}/${chemin}`, { method, headers: { authorization: `Bearer ${jeton}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }, body: corps && JSON.stringify(corps) });
  if (!r.ok) throw new Error(`${method} ${chemin} : ${r.status} ${(await r.json().catch(() => ({}))).message ?? ''}`);
  return r.status === 204 ? null : r.json();
}
const sort = (cle, valeur) => { console.log(`${cle}=${valeur}`); appendFileSync(process.env.GITHUB_OUTPUT, `${cle}=${valeur}\n`); };
const retardDe = async tete => (await api(`compare/main...${tete}`)).behind_by;

async function trie(regle) {
  const prs = (await api(`pulls?state=open&per_page=100&head=${encodeURIComponent(depot.split('/')[0] + ':' + branche)}`)).filter(p => p.head.sha === sha);
  if (prs.length !== 1) return console.log(`${prs.length} PR ouverte pour ${sha} : rien à faire.`);
  const pr = prs[0];
  if (pr.draft || pr.head.repo?.full_name !== depot || !regle.auteurs.includes(pr.user.login)) return console.log('Brouillon, copie du dépôt ou auteur hors liste : pas de revue.');
  // La branche visée telle qu'elle est maintenant : sinon, le travail des autres PR semblerait faire partie de celle-ci.
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
  git('fetch', '-q', 'origin', sha);
  git('fetch', '-q', 'origin', `refs/heads/${pr.base.ref}`);
  const base = git('rev-parse', 'FETCH_HEAD').trim();
  const fichiers = git('diff', '--name-only', '--no-renames', '-z', `${base}...${sha}`).split('\0').filter(Boolean);
  if (!fichiers.length) return console.log('Aucun fichier changé.');
  sort('numero', pr.number);
  sort('base', base);
  sort('zones', JSON.stringify(zonesDe(regle, fichiers)));
}

async function verdict(regle) {
  const { NUMERO: n, ZONES_VUES, REVUE } = process.env, zones = JSON.parse(ZONES_VUES), revue = lisRevue(REVUE);
  const pr = await api(`pulls/${n}`);
  const d = decide(regle, { pr, sha, zones, revue, retard: await retardDe(sha), tests: (await api(`commits/${sha}/check-runs?per_page=100`)).check_runs });
  let fusion = '';
  if (d.fusionne && regle.fusion === 'active') {
    // GitHub refuse si la branche a bougé entre-temps.
    try { await api(`pulls/${n}/merge`, 'PUT', { sha, merge_method: 'merge' }); fusion = 'faite'; } catch (e) { fusion = e.message; }
  }
  const grave = !revue || revue.graves.length > 0;
  await api(`statuses/${sha}`, 'POST', { context: 'revue-securite', state: grave ? 'failure' : 'success',
    description: !revue ? 'Revue incomplète, à relancer' : grave ? 'Défaut grave trouvé, voir le commentaire' : d.accords.length ? 'Rien de grave, accord de Robin demandé' : 'Rien de grave' });
  for (const c of await api(`issues/${n}/comments?per_page=100`)) if (c.user.login === 'github-actions[bot]' && c.body.startsWith(MARQUE)) await api(`issues/comments/${c.id}`, 'DELETE');
  await api(`issues/${n}/comments`, 'POST', { body: commentaire(regle, d, { sha, zones, revue }, fusion) });
  // Une fusion faite avec le jeton de GitHub Actions ne lance pas les tests de main : on les demande.
  if (fusion === 'faite') await api('actions/workflows/tests.yml/dispatches', 'POST', { ref: 'main' });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const regle = JSON.parse(readFileSync(new URL('regle.json', import.meta.url), 'utf8'));
  const rejoue = () => {
    const r = essai(JSON.parse(process.env.CAS), lisRevue(process.env.REVUE));
    console.log(r.texte); appendFileSync(process.env.GITHUB_STEP_SUMMARY, r.texte + '\n'); if (!r.vu) process.exitCode = 1;
  };
  await ({ trier: trie, verdict, essai: rejoue })[process.argv[2]](regle);
}
