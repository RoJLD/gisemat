const URL_BREVO = 'https://api.brevo.com/v3/transactionalSMS/send';
const ATTENTES = [60e3, 5 * 60e3, 15 * 60e3, 60 * 60e3];

/** Envoie les SMS notés dans la base. Sans clé, ils sont marqués « simule » et rien ne part. */
export function facteur(db, { cle, expediteur, requete = fetch }) {
  if (cle && !/^([A-Za-z0-9]{1,11}|\d{12,15})$/.test(expediteur)) throw new Error('SMS_EXPEDITEUR : 11 lettres ou chiffres au maximum, sans espace ni accent.');
  let enCours = false;
  return async function envoie() {
    if (enCours) return;
    enCours = true;
    try {
      for (const s of db.tous("SELECT * FROM sms WHERE statut='attente' AND prochain<=? ORDER BY id LIMIT 50", Date.now())) {
        if (!cle) { db.change('sms', s.id, { statut: 'simule' }); continue; }
        let erreur, definitif = false;
        try {
          const r = await requete(URL_BREVO, {
            method: 'POST', signal: AbortSignal.timeout(15e3), headers: { 'api-key': cle, 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ sender: expediteur, recipient: s.vers, content: s.texte, type: 'transactional' }),
          });
          if (r.ok) { db.change('sms', s.id, { statut: 'envoye', erreur: null }); continue; }
          erreur = `Brevo a répondu ${r.status} : ${(await r.text()).slice(0, 200)}`;
          definitif = r.status < 500 && r.status !== 429;
        } catch (e) { erreur = 'Brevo ne répond pas : ' + e.message; }
        const attente = ATTENTES[s.essais];
        db.change('sms', s.id, { statut: definitif || !attente ? 'echec' : 'attente', essais: s.essais + 1, prochain: Date.now() + (attente ?? 0), erreur });
      }
    } finally { enCours = false; }
  };
}
