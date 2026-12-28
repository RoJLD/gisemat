import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { geocodeur, distance } from '../src/lieux.js';
import { ouvreBase } from '../src/base.js';
import { creePositions } from '../src/positions.js';
import { lance, demande } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const ADR = demande().adresse, ICI = { lat: 45.75, lon: 4.85 }, LOIN = { lat: 45.76, lon: 4.85 };
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-101', vol: 8, nb: 3 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP' }), chef = await A.invite(patron, ['chef'], client), chauffeur = await A.invite(patron, ['chauffeur']);
  const { secret } = await patron.agit('cleTraceurs'); await patron.agit('poserTraceur', { num: 'B-101', ref: 'T1' });
  A.db.fait('UPDATE traceurs SET depuis=0');
  return { patron, chef, chauffeur, envoie: (o, cle = secret) => A.visiteur().post('/api/traceurs', o, { authorization: 'Bearer ' + cle }) };
};
const posee = async (m, ou) => { await m.chef.agit('commander', demande()); const [c] = (await m.chauffeur.etat()).commandes; assert.equal((await m.chauffeur.agit('poser', { id: c.id, num: 'B-101', ou })).code, 200); return c.id; };
const vue = async v => (await v.etat()).commandes[0];

test('une benne suit son traceur, et un départ sans mission est signalé', async () => {
  const m = await monte(); await posee(m, { ...ICI, precision: 10 });
  assert.equal((await vue(m.chef)).ou.source, 'pose');
  assert.equal((await m.envoie({ traceur: 'T1', ...ICI }, 'faux')).code, 401);
  assert.equal((await m.envoie({ traceur: 'T1', lat: 200, lon: 0 })).code, 400);
  const r = await m.envoie([{ traceur: 'T1', ...ICI, pile: 80 }, { traceur: 'X', ...ICI }]); assert.deepEqual([r.recues, r.inconnus], [1, ['X']]);
  assert.equal((await vue(m.patron)).bouge, undefined);
  await m.envoie({ traceur: 'T1', ...LOIN });
  const c = await vue(m.patron); assert.ok(c.bouge > 1000); assert.equal(c.ou.lat, LOIN.lat); assert.equal(c.ou.source, 'traceur');
  assert.equal((await vue(m.chef)).bouge, undefined); assert.equal((await vue(m.chef)).ou.lat, LOIN.lat, 'le client suit sa benne');
  await m.envoie({ traceur: 'T1', ...ICI, le: Date.now() - 36e5 }); assert.equal((await vue(m.patron)).ou.lat, LOIN.lat, 'une vieille position ne remplace pas la récente');
  await m.patron.agit('benneEnPlace', { num: 'B-101' }); assert.equal((await vue(m.patron)).bouge, undefined);
  A.db.fait('UPDATE traceurs SET vu=vu-?', 3 * 864e5); assert.equal((await m.patron.etat()).bennes.find(b => b.num === 'B-101').traceur.muet, true);
});

test('après l’enlèvement, le client ne voit plus où est la benne', async () => {
  const m = await monte(), id = await posee(m); await m.chef.agit('demanderEnlevement', { id, jour: demande().jour, creneau: 1 });
  await m.chauffeur.agit('partir', { id }); await m.envoie({ traceur: 'T1', ...ICI }); await m.envoie({ traceur: 'T1', ...LOIN, le: Date.now() + 5 });
  assert.equal((await vue(m.patron)).bouge, undefined, 'un camion est en route');
  await m.chauffeur.agit('enlever', { id, num: 'B-101' }); await m.envoie({ traceur: 'T1', lat: 44, lon: 4 });
  assert.notEqual((await vue(m.chef)).ou?.lat, 44); assert.ok(!JSON.stringify(await m.chef.etat()).includes('"traceur"'));
});

test('un camion n’est suivi que pendant la tournée, et seulement par son entreprise', async () => {
  const m = await monte(), autre = await monte(), envoi = o => m.chauffeur.post('/api/position', o);
  assert.equal((await m.chauffeur.agit('demarrerSuivi')).code, 409, 'fermé tant que le patron ne l’ouvre pas');
  await m.patron.agit('regler', { suivi: 1 }); assert.equal((await envoi(ICI)).code, 409, 'pas démarré');
  await m.chauffeur.agit('demarrerSuivi'); assert.equal((await envoi({ ...ICI, precision: 8 })).code, 200);
  assert.deepEqual((await m.patron.etat()).camions.map(c => [c.nom, c.lat]), [['Personne', ICI.lat]]);
  assert.equal((await autre.patron.etat()).camions.length, 0);
  for (const v of [m.chef, m.chauffeur]) assert.equal((await v.etat()).camions, undefined);
  for (const v of [m.chef, m.patron]) assert.equal((await v.post('/api/position', ICI)).code, 409);
  await m.chauffeur.agit('arreterSuivi'); assert.equal((await envoi(ICI)).code, 409); assert.equal((await m.patron.etat()).camions.length, 0);
  await m.chauffeur.agit('demarrerSuivi'); await m.patron.agit('regler', { suivi: 0 }); assert.equal((await envoi(ICI)).code, 409);
  await m.patron.agit('regler', { suivi: 1 }); await m.chauffeur.agit('demarrerSuivi'); await m.chauffeur.post('/api/deconnexion', {});
  assert.equal(A.db.un('SELECT count(*) AS n FROM suivis WHERE fin IS NULL').n, 0, 'se déconnecter arrête le suivi');
});

test('les trajets sont effacés après 60 jours, pas les lieux de pose', async () => {
  const m = await monte(); await posee(m, { ...ICI, precision: 10 }); await m.envoie({ traceur: 'T1', ...ICI });
  await m.patron.agit('regler', { suivi: 1 }); await m.chauffeur.agit('demarrerSuivi'); await m.chauffeur.post('/api/position', ICI);
  creePositions(A.db).purge(Date.now() + 61 * 864e5);
  assert.deepEqual(A.db.tous("SELECT DISTINCT objet FROM positions").map(x => x.objet), ['benne']);
});

test('une adresse est cherchée une fois, et une réponse douteuse est écartée', async () => {
  const db = ouvreBase(':memory:'), vus = [];
  const rep = (type, score, lat, lon) => ({ ok: true, status: 200, json: async () => ({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { type, score } }] }) });
  db.ajoute('organisations', { id: 'a', nom: 'A', depot: '1 rue A, 69003 Lyon', cree: 1 }); db.ajoute('organisations', { id: 'b', nom: 'B', depot: '2 rue B, 69003 Lyon', cree: 1 }); db.ajoute('organisations', { id: 'c', nom: 'C', depot: '3 rue C, 69003 Lyon', cree: 1 });
  const cherche = geocodeur(db, { url: 'http://x', requete: async u => { const q = new URL(u).searchParams.get('q'); vus.push(q); return q[0] === '1' ? rep('housenumber', 0.9, 45.757, 4.85) : q[0] === '2' ? rep('housenumber', 0.9, 48.85, 2.35) : rep('street', 0.9, 45.757, 4.85); } });
  await cherche(); await cherche();
  assert.equal(vus.length, 3); assert.deepEqual(db.tous('SELECT adresse FROM adresses WHERE lat IS NOT NULL').map(x => x.adresse), ['1 rue A, 69003 Lyon']);
  assert.ok(Math.abs(distance(ICI, LOIN) - 1.11) < 0.02); db.ferme();
});
