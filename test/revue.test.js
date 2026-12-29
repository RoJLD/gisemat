import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commentaire, decide, essai, lisRevue, propre, zonesDe, ZONES } from '../.github/revue/revue.js';

const regle = JSON.parse(readFileSync(new URL('../.github/revue/regle.json', import.meta.url)));
const sha = 'a'.repeat(40), depot = { full_name: 'RoJLD/uberwaste' };
const avis = (plus = {}) => ({ suppositions: [], complet: true, resume: 'Rien.', graves: [], autres: [], zones: Object.fromEntries(ZONES.map(z => [z, { touche: false, raison: '' }])), ...plus });
const defaut = { fichier: 'src/a.js', ligne: 3, titre: 'Fuite', scenario: 'Un client lit tout.' };
const cas = (plus = {}, pr = {}) => ({
  sha, retard: 0, zones: {}, revue: avis(),
  pr: { state: 'open', draft: false, user: { login: 'RoJLD' }, head: { sha, repo: depot }, base: { ref: 'main', repo: depot }, ...pr },
  tests: regle.tests.map((name, id) => ({ id, name, conclusion: 'success', app: { slug: 'github-actions' } })), ...plus,
});

test('une PR saine, à jour et hors des zones sensibles fusionne', () => {
  assert.deepEqual(decide(regle, cas()), { blocages: [], accords: [], fusionne: true });
});

test('chaque condition manquante suffit à empêcher la fusion', () => {
  const t = cas().tests;
  for (const c of [
    cas({}, { state: 'closed' }), cas({}, { draft: true }), cas({}, { user: { login: 'inconnu' } }),
    cas({}, { head: { sha: 'b'.repeat(40), repo: depot } }), cas({}, { head: { sha, repo: { full_name: 'autre/uberwaste' } } }), cas({}, { head: { sha, repo: null } }),
    cas({}, { base: { ref: 'claude/autre', repo: depot } }), cas({ retard: 1 }), cas({ retard: undefined }),
    cas({ tests: t.slice(1) }), cas({ tests: [...t, { ...t[0], id: 9, conclusion: 'failure' }] }), cas({ tests: [t[0], { ...t[1], conclusion: null }] }),
    cas({ revue: null }), cas({ revue: avis({ graves: [defaut] }) }),
  ]) { const d = decide(regle, c); assert.equal(d.fusionne, false); assert.equal(d.blocages.length, 1); }
});

test('sans test lancé par GitHub Actions, rien ne fusionne', () => {
  assert.equal(decide(regle, cas({ tests: [] })).fusionne, false);
  assert.equal(decide(regle, cas({ tests: cas().tests.map(x => ({ ...x, app: { slug: 'autre' } })) })).fusionne, false);
});

test('l’accord de Robin est demandé par les fichiers ou par la revue', () => {
  assert.deepEqual(decide(regle, cas({ zones: { donnees: ['src/base.js'] } })).accords, ['donnees']);
  const zones = { ...avis().zones, argent: { touche: true, raison: 'Un prix change.' } };
  const d = decide(regle, cas({ revue: avis({ zones }) }));
  assert.deepEqual([d.accords, d.fusionne], [['argent'], false]);
});

test('la revue et sa règle sont elles-mêmes protégées, et la fusion reste à l’essai', () => {
  for (const f of ['.github/workflows/tests.yml', '.github/revue/regle.json', 'render.yaml', 'package.json']) assert.ok(zonesDe(regle, [f]).ligne, f);
  assert.ok(zonesDe(regle, ['src/base.js']).donnees);
  assert.deepEqual(zonesDe(regle, ['public/appli.css', 'src-base.js']), {});
  assert.equal(regle.fusion, 'a-blanc');
  assert.deepEqual(Object.keys(regle.zones), [...ZONES, 'inconnu']);
});

test('un fichier du serveur pas encore classé demande un accord', () => {
  const zones = zonesDe(regle, ['src/nouveau.js', 'src/bilan.js', 'public/nouveau.js']);
  assert.deepEqual(zones, { inconnu: ['src/nouveau.js'] });
  const c = cas({ zones }), d = decide(regle, c);
  assert.deepEqual([d.accords, d.fusionne], [['inconnu'], false]);
  assert.match(commentaire(regle, d, c, ''), /pas encore classé.*src\/nouveau\.js/);
  const absents = [...regle.libres, ...Object.values(regle.zones).flatMap(z => z.fichiers)].filter(f => !f.startsWith('test/') && !existsSync(new URL('../' + f, import.meta.url)));
  assert.deepEqual(absents, [], 'la règle nomme un fichier qui n’existe plus');
});

test('un défaut connu compte comme vu seulement s’il est grave et au bon endroit', () => {
  const connu = { nom: 'Essai', fichiers: ['src/a.js'] };
  assert.equal(essai(connu, avis({ graves: [{ ...defaut, fichier: 'code/src/a.js' }] })).vu, true);
  for (const r of [null, avis(), avis({ autres: [defaut] }), avis({ graves: [{ ...defaut, fichier: 'src/b.js' }] })]) assert.equal(essai(connu, r).vu, false);
});

test('une réponse absente, partielle ou mal formée ne vaut rien', () => {
  assert.ok(lisRevue(JSON.stringify(avis({ graves: [defaut] }))));
  const { zones, ...sansZones } = avis(), { suppositions, ...sansSuppositions } = avis();
  for (const r of ['', undefined, 'null', '{}', 'ok', JSON.stringify(avis({ complet: false })), JSON.stringify(sansZones), JSON.stringify(sansSuppositions), JSON.stringify(avis({ graves: 'aucun' })), JSON.stringify(avis({ graves: [{}] })), JSON.stringify(avis({ zones: { ...zones, argent: {} } }))]) assert.equal(lisRevue(r), null);
});

test('le commentaire public ne cite personne, ne porte ni lien, ni balise, ni clé', () => {
  const t = propre('@robin <img src=x> ![a](https://pirate.fr/?x=1) https://pirate.fr sk-ant-oat01-Ab_c-9');
  assert.doesNotMatch(t, /@robin|<|https?:|pirate\.fr\/\?|oat01/);
  const revue = avis({ autres: [defaut] }), c = cas({ revue });
  const texte = commentaire(regle, decide(regle, c), c, '');
  assert.match(texte, /aurait été fusionnée seule/);
  assert.match(texte, /src\/a\.js:3/);
});

test('la préparation ne garde ni lien vers l’extérieur, ni réglage pour Claude', { skip: process.platform === 'win32' }, () => {
  const d = mkdtempSync(join(tmpdir(), 'revue-')), git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@exemple.fr', '-c', 'commit.gpgsign=false', ...a], { cwd: d, encoding: 'utf8' }).trim();
  try {
    git('init', '-q'); writeFileSync(join(d, 'a.js'), '1\n'); git('add', '.'); git('commit', '-qm', 'un'); const base = git('rev-parse', 'HEAD');
    mkdirSync(join(d, 'sous/.claude'), { recursive: true });
    for (const f of ['sous/.claude/settings.json', 'CLAUDE.md', 'sous/AGENTS.md', '.mcp.json', 'a.js']) writeFileSync(join(d, f), '2\n');
    symlinkSync('/proc/self/environ', join(d, 'lien'));
    git('add', '.'); git('commit', '-qm', 'deux');
    execFileSync(fileURLToPath(new URL('../.github/revue/prepare.sh', import.meta.url)), [base, git('rev-parse', 'HEAD'), join(d, 'sortie')], { cwd: d });
    for (const f of ['sous/.claude', 'CLAUDE.md', 'sous/AGENTS.md', '.mcp.json']) assert.equal(existsSync(join(d, 'sortie/code', f)), false, f);
    assert.ok(!lstatSync(join(d, 'sortie/code/lien'), { throwIfNoEntry: false })?.isSymbolicLink());
    assert.equal(readFileSync(join(d, 'sortie/code/a.js'), 'utf8'), '2\n');
    assert.match(readFileSync(join(d, 'sortie/modification.diff'), 'utf8'), /proc\/self\/environ/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('quand Claude échoue, le journal dit pourquoi sans montrer de clé', { skip: process.platform === 'win32' }, () => {
  const d = mkdtempSync(join(tmpdir(), 'relis-'));
  try {
    writeFileSync(join(d, 'claude'), `#!/bin/sh\ncat > /dev/null\necho '{"is_error":true,"result":"Jeton refusé sk-ant-oat01-Ab_c"}'\nexit 1\n`, { mode: 0o755 });
    const dit = execFileSync(fileURLToPath(new URL('../.github/revue/relis.sh', import.meta.url)), [d, join(d, 'r.json')], { encoding: 'utf8', env: { ...process.env, PATH: d + ':' + process.env.PATH } });
    assert.match(dit, /Jeton refusé \[clé masquée\]/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
