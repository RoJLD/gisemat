import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ouvreBase } from '../src/base.js';
import { lance, demande, MDP, siretTest } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());

const loueur = async nom => { const v = await A.entreprise(nom); await v.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 3 }); return v; };
/** Un chantier suivi par un premier loueur, puis relié à un deuxième. */
const deuxLoueurs = async () => {
  const un = await loueur('Loueur Un'), deux = await loueur('Loueur Deux');
  const { id: fiche } = await un.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(un, ['siege'], fiche);
  await reprise(siege); const chef = await A.invite(siege, ['chef']);
  const { codeLoueur } = await siege.agit('creerCode');
  return { un, deux, fiche, siege, chef, codeLoueur, lie: await deux.agit('relierClient', { code: codeLoueur }) };
};
/** Le siège reprend la gestion de ses accès, avec un nouveau mot de passe. */
const NEUF = 'nouveau-mot-de-passe', reprise = async v => assert.equal((await v.post('/api/reprise', { mdp: NEUF, code: await A.codeIdentite(v) })).code, 200);
const org = async v => (await v.etat()).moi;

test('un chantier commande chez deux loueurs avec un seul compte', async () => {
  const { un, deux, siege, chef } = await deuxLoueurs(), L = (await siege.etat()).loueurs;
  assert.deepEqual(L.map(l => l.nom), ['Loueur Deux', 'Loueur Un']);
  await deux.agit('regler', { v8: 500 });
  assert.match((await siege.agit('commander', demande())).erreur, /Choisis le loueur/);
  for (const l of L) assert.equal((await siege.agit('commander', demande({ loueur: l.id }))).statut, 'acceptee');
  const C = (await siege.etat()).commandes;
  assert.deepEqual(C.map(c => c.prix).sort(), [310, 520]); assert.deepEqual(C.map(c => c.loueur).sort(), L.map(l => l.id).sort());
  assert.ok(C.every(c => !('client' in c) && !('prestataire' in c)));
  assert.equal((await chef.etat()).commandes.length, 0, 'le chef ne voit que ses commandes');
  assert.ok((await chef.etat()).loueurs.every(l => !l.tarifs), 'le chef ne voit pas les tarifs');
  for (const v of [un, deux]) assert.equal((await v.etat()).commandes.length, 1);
});

test('un loueur ne voit pas les autres loueurs de son client, ni leurs commandes', async () => {
  const { un, deux, siege } = await deuxLoueurs(), L = (await siege.etat()).loueurs;
  await siege.agit('commander', demande({ loueur: L.find(l => l.nom === 'Loueur Un').id }));
  const [{ id }] = (await siege.etat()).commandes, brut = JSON.stringify(await deux.etat());
  assert.ok(!brut.includes('Loueur Un') && !brut.includes(id));
  assert.equal((await deux.agit('annuler', { id })).code, 404);
  assert.ok(!JSON.stringify(await un.etat()).includes('Loueur Deux'));
});

test('avec un deuxième loueur, le premier ne gère plus les accès du client', async () => {
  const un = await loueur('Loueur Un'), { id: fiche } = await un.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(un, ['siege'], fiche);
  const { lien } = await un.agit('inviter', { nom: 'En attente', email: 'attente@exemple.fr', profils: ['siege'], client: fiche });
  const idSiege = (await un.etat()).equipe.find(p => p.client && p.pret).id;
  assert.equal((await siege.etat()).equipe, undefined); assert.equal((await siege.agit('inviter', { nom: 'X', email: 'x1@exemple.fr', profils: ['chef'] })).code, 403);
  assert.equal((await siege.agit('creerCode')).code, 409, 'pas de code tant que le loueur gère les accès');
  await reprise(siege); assert.equal((await siege.agit('creerCode')).code, 200);
  assert.equal((await un.agit('nouveauLien', { id: idSiege })).code, 404);
  assert.equal((await un.agit('retirerAcces', { id: idSiege })).code, 404);
  assert.match((await un.agit('inviter', { nom: 'X', email: 'x2@exemple.fr', profils: ['siege'], client: fiche })).erreur, /gère lui-même/);
  assert.ok((await un.etat()).equipe.every(p => !p.client));
  assert.equal((await A.visiteur().post('/api/lien', { jeton: lien.split('/').at(-1) })).code, 410, 'les liens déjà donnés par le loueur ne servent plus');
  const e = await siege.etat();
  assert.equal(e.equipe.length, 1);
  assert.ok((await siege.agit('inviter', { nom: 'Chef', email: 'chef-siege@exemple.fr', profils: ['chef'] })).lien);
  assert.equal((await siege.agit('inviter', { nom: 'X', email: 'x3@exemple.fr', profils: ['patron'] })).code, 400);
  assert.equal((await siege.agit('retirerAcces', { id: e.moi.id })).code, 400, 'il reste toujours quelqu’un pour gérer les accès');
});

test('quand le client reprend ses accès, ceux que le loueur a ouverts sont fermés', async () => {
  const un = await loueur('Loueur Un'), deux = await loueur('Loueur Deux'), { id: fiche } = await un.agit('ajouterClient', { nom: 'BTP Exemple' });
  const siege = await A.invite(un, ['siege'], fiche), autre = await A.invite(un, ['siege'], fiche), chef = await A.invite(un, ['chef'], fiche);
  await chef.agit('commander', demande());
  const { email } = (await siege.etat()).moi, chefMail = (await chef.etat()).moi.email, autreMail = (await autre.etat()).moi.email;
  const second = A.visiteur(); await second.post('/api/connexion', { email, mdp: MDP }); assert.equal((await second.etat()).code, 200);
  const code = await A.codeIdentite(siege);
  for (const [v, mdp, attendu] of [[chef, NEUF, 403], [un, NEUF, 403], [A.visiteur(), NEUF, 401], [siege, 'court', 400], [siege, MDP, 400]]) assert.equal((await v.post('/api/reprise', { mdp, code })).code, attendu);
  assert.equal((await autre.etat()).code, 200, 'un refus ne ferme rien');
  assert.equal((await siege.post('/api/reprise', { mdp: NEUF, code })).code, 200);
  assert.equal((await siege.etat()).code, 200); assert.equal((await siege.post('/api/reprise', { mdp: MDP })).code, 409);
  for (const v of [second, autre, chef]) assert.equal((await v.etat()).code, 401);
  for (const [e, mdp, code] of [[email, MDP, 401], [autreMail, MDP, 401], [chefMail, MDP, 401], [email, NEUF, 200]]) assert.equal((await A.visiteur().post('/api/connexion', { email: e, mdp })).code, code);
  assert.match((await un.agit('inviter', { nom: 'X', email: autreMail, profils: ['siege'], client: fiche })).erreur, /gère lui-même/);
  assert.equal((await un.agit('inviter', { nom: 'X', email: autreMail, profils: ['chauffeur'] })).code, 400);
  assert.equal((await deux.agit('relierClient', { code: (await siege.agit('creerCode')).codeLoueur })).code, 200);
  const { lien } = await siege.agit('inviter', { nom: 'Chef', email: chefMail, profils: ['chef'] });
  await chef.post('/api/lien/utiliser', { jeton: lien.split('/').at(-1), mdp: NEUF });
  assert.equal((await chef.etat()).commandes.length, 1, 'le chef retrouve ses commandes');
});

test('un code ne sert qu’une fois, et un code inventé est refusé', async () => {
  const { codeLoueur, siege, deux, chef } = await deuxLoueurs(), trois = await loueur('Loueur Trois');
  assert.equal((await trois.agit('relierClient', { code: codeLoueur })).code, 400);
  assert.equal((await trois.agit('relierClient', { code: 'AAAAA-AAAAA' })).code, 400);
  const { codeLoueur: neuf } = await siege.agit('creerCode');
  assert.match((await deux.agit('relierClient', { code: neuf })).erreur, /déjà relié/);
  assert.equal((await trois.agit('relierClient', { code: neuf.toLowerCase().replace('-', ' ') })).code, 200, 'un refus ne consomme pas le code');
  assert.equal((await chef.agit('creerCode')).code, 403);
  assert.ok(!A.db.tous('SELECT reponse FROM operations').some(o => o.reponse.includes('codeLoueur')));
});

test('un client créé en double chez deux loueurs redevient une seule organisation', async () => {
  const un = await loueur('Loueur Un'), deux = await loueur('Loueur Deux');
  const { id: f1 } = await un.agit('ajouterClient', { nom: 'BTP Exemple' }), { id: f2 } = await deux.agit('ajouterClient', { nom: 'BTP Exemple' });
  const siege = await A.invite(un, ['siege'], f1), double = await A.invite(deux, ['chef'], f2);
  await double.agit('commander', demande()); await reprise(siege); await deux.agit('modifierClient', { id: f2, facturation: { siret: siretTest((await siege.etat()).identite.siren) } });
  const email = (await deux.etat()).equipe.find(p => p.client).email, { codeLoueur } = await siege.agit('creerCode');
  assert.match((await deux.agit('relierClient', { code: codeLoueur })).erreur, /déjà un client/);
  assert.equal((await deux.agit('relierClient', { code: codeLoueur, client: f2 })).id, f2);
  assert.equal((await siege.etat()).commandes.length, 1, 'la commande passée chez le deuxième loueur est retrouvée');
  assert.equal((await double.etat()).code, 401, 'un accès ouvert par le loueur n’entre pas chez le client sans son accord');
  const { lien } = await siege.agit('inviter', { nom: 'Chef', email, profils: ['chef'] });
  await double.post('/api/lien/utiliser', { jeton: lien.split('/').at(-1), mdp: MDP });
  assert.equal((await double.etat()).commandes.length, 1);
  assert.equal(A.db.tous("SELECT 1 FROM organisations WHERE nom='BTP Exemple' AND id NOT IN (SELECT organisation FROM clients)").length, 0);
});

test('un chantier et une recyclerie s’inscrivent seuls', async () => {
  const chantier = await A.entreprise('Chantier Seul', 'chantier'), rec = await A.entreprise('Recyclerie Test', 'recyclerie');
  assert.equal((await chantier.etat()).loueurs.length, 0);
  assert.match((await chantier.agit('commander', demande())).erreur, /Relie d’abord/);
  const e = await rec.etat();
  assert.equal(e.moi.role, 'recyclerie'); assert.deepEqual(e.commandes, []); assert.equal(e.equipe.length, 1);
  const acheteur = await A.invite(rec, ['acheteur']);
  assert.equal((await org(acheteur)).entreprise, 'Recyclerie Test');
  for (const [a, d] of [['inviter', { nom: 'X', email: 'x4@exemple.fr', profils: ['responsable'] }], ['commander', demande()], ['creerCode', {}]]) assert.equal((await acheteur.agit(a, d)).code, 403, a);
  for (const [a, d] of [['commander', demande()], ['ajouterBennes', { num: 'Z1', vol: 8, nb: 1 }], ['relierClient', { code: 'X' }]]) assert.equal((await rec.agit(a, d)).code, 403, a);
  assert.equal((await rec.appel('GET', '/api/calendrier?vol=8')).code, 403);
  for (const v of [rec, chantier]) assert.equal((await v.brut('POST', '/api/document?type=kbis&expire=2099-01-01', Buffer.from('%PDF-1.7'))).code, 403, 'les documents ne concernent que les loueurs');
  assert.equal((await A.visiteur().post('/api/inscription', { entreprise: 'X', role: 'pirate', nom: 'X', email: 'pirate@exemple.fr', mdp: MDP })).code, 400);
});

test('un chantier ne lit pas le planning d’un loueur qui n’est pas le sien', async () => {
  const { siege } = await deuxLoueurs(), autre = await loueur('Inconnu'), { id } = A.db.un("SELECT id FROM organisations WHERE nom='Inconnu'");
  assert.equal((await siege.appel('GET', '/api/calendrier?vol=8&loueur=' + id)).code, 404);
  assert.equal((await siege.agit('commander', demande({ loueur: id }))).code, 400);
  assert.equal((await autre.appel('GET', '/api/calendrier?vol=8')).code, 200);
});

test('une base d’avant les organisations passe à la nouvelle sans rien perdre', () => {
  const dir = mkdtempSync(join(tmpdir(), 'uw-')), chemin = join(dir, 'a.db');
  try {
    const v1 = ouvreBase(chemin, 3);
    v1.fait("INSERT INTO prestataires VALUES ('p1','Un','{\"v8\":300}',1,NULL,NULL),('p2','Deux','{}',2,'motif','Dépôt')");
    v1.fait("INSERT INTO clients VALUES ('c1','p1','BTP',3),('c2','p2','BTP',4)");
    for (const [id, p, c, pr] of [['u1', 'p1', null, 'patron'], ['u2', 'p1', 'c1', 'siege'], ['u3', 'p2', 'c2', 'chef']]) v1.ajoute('utilisateurs', { id, prestataire: p, client: c, nom: id, email: id + '@x.fr', mdp: 'h', profils: JSON.stringify([pr]), cree: 5 });
    v1.ajoute('utilisateurs', { id: 'op', plateforme: 1, nom: 'op', email: 'op@x.fr', profils: '[]', cree: 5 });
    v1.ajoute('sessions', { hash: 's', utilisateur: 'u2', expire: 9 }); v1.ajoute('bennes', { id: 'b1', prestataire: 'p1', num: 'B1', vol: 8, cree: 1 });
    v1.ajoute('commandes', { id: 'k1', prestataire: 'p1', client: 'c1', auteur: 'u2', ref: 'R', source: 'Appli', statut: 'posee', dechet: 'bois', vol: 8, adresse: 'a', contactNom: '', contactTel: '', sol: 'prive', jour: '2026-01-05', creneau: 1, prix: 1, joursInclus: 1, locJour: 1, tonnesIncluses: 1, prixSup: 1, benne: 'b1', cree: 1 });
    v1.ajoute('journal', { prestataire: 'p1', par: 'u1', quoi: 'q', detail: '', le: 1, recu: 1 });
    v1.ajoute('bascules', { prestataire: 'p1', hash: 'h' }); v1.ajoute('sorties', { prestataire: 'p1', dechet: 'bois', kg: 1, vers: 'x', par: 'u1', le: 1 });
    v1.ajoute('documents', { id: 'd', prestataire: 'p2', type: 'kbis', nom: 'k', mime: 'application/pdf', contenu: Buffer.from('x'), expire: '2099-01-01', par: 'u3', le: 1 });
    // u2 commandait aussi chez p2 : son accès d'origine et ses droits là-bas restent.
    v1.fait("INSERT INTO acces VALUES ('u2','c1','p1','[\"chef\"]',1,1),('u2','c2','p2','[\"siege\"]',1,2)");
    v1.ajoute('tickets', { id: 't', prestataire: 'p1', auteur: 'u2', commande: 'k1', sujet: 's', cree: 1 }); v1.ajoute('messages', { ticket: 't', plateforme: 0, par: 'u2', texte: 'x', le: 1 });
    v1.ajoute('photos', { id: 'f', commande: 'k1', moment: 'Pose', contenu: Buffer.from('x'), par: 'u1', le: 1 });
    v1.ferme();
    const v2 = ouvreBase(chemin);
    assert.deepEqual(v2.tous('SELECT id, organisation, role FROM utilisateurs ORDER BY id').map(u => [u.id, u.organisation, u.role].join()), ['op,,', 'u1,p1,loueur', 'u2,c1,chantier', 'u3,c2,chantier']);
    assert.deepEqual(v2.tous("SELECT o.gerant, r.role FROM organisations o JOIN roles r ON r.organisation=o.id ORDER BY o.id").map(o => [o.gerant, o.role].join()), ['p1,chantier', 'p2,chantier', ',loueur', ',loueur']);
    assert.equal(v2.un('SELECT k.organisation FROM commandes c JOIN clients k ON k.id=c.client').organisation, 'c1');
    assert.equal(v2.un('SELECT reglages FROM organisations WHERE id=?', 'p1').reglages, '{"v8":300}');
    for (const t of ['sessions', 'bennes', 'journal', 'bascules', 'sorties', 'documents', 'tickets', 'messages', 'photos']) assert.equal(v2.tous(`SELECT * FROM ${t}`).length, 1, t);
    assert.equal(v2.un("SELECT suspendu FROM organisations WHERE id='p2'").suspendu, 'motif');
    assert.throws(() => v2.fait("UPDATE documents SET prestataire='rien'"), /FOREIGN KEY/);
    assert.equal(v2.un('SELECT organisation FROM tickets').organisation, 'c1'); assert.equal(v2.un("SELECT profils FROM utilisateurs WHERE id='u2'").profils, '["chef"]');
    // Les liens entre tables suivent les nouvelles tables, et sont de nouveau vérifiés.
    assert.throws(() => v2.fait("INSERT INTO sessions (hash, utilisateur, expire) VALUES ('x','personne',1)"), /FOREIGN KEY/);
    assert.throws(() => v2.fait("UPDATE commandes SET client='rien'"), /FOREIGN KEY/);
    assert.throws(() => v2.fait("UPDATE utilisateurs SET role='recyclerie' WHERE id='u1'"), /FOREIGN KEY/);
    v2.ferme();
    const brut = new DatabaseSync(chemin); assert.equal(brut.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); brut.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
