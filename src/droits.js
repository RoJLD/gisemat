// Les droits s'additionnent : le plus fort gagne. 0 aucun, 1 voir, 2 agir, 3 régler.
export const DOMAINES = ['camions', 'parc', 'commandes', 'bascule', 'matiere', 'finances', 'equipe', 'prix'];

export const PROFILS = {
  chauffeur: { nom: 'Chauffeur', droits: { camions: 2 } },
  peseur: { nom: 'Agent de bascule', droits: { bascule: 2 } },
  camions: { nom: 'Responsable camions', droits: { camions: 3, commandes: 1 } },
  exploitation: { nom: 'Responsable exploitation', droits: { parc: 3, bascule: 3, camions: 1 } },
  chantiers: { nom: 'Responsable chantiers', droits: { commandes: 3, parc: 1, prix: 1 } },
  matiere: { nom: 'Responsable matière', droits: { matiere: 3, bascule: 1 } },
  finances: { nom: 'Responsable financier', droits: { finances: 3, matiere: 1, commandes: 1, parc: 1, camions: 1, bascule: 1, prix: 1 } },
  patron: { nom: 'Patron', droits: { camions: 3, parc: 3, commandes: 3, bascule: 3, matiere: 3, finances: 3, equipe: 3, prix: 1 } },
};

export const PROFILS_CLIENT = {
  chef: { nom: 'Chef de chantier', droits: {} },
  siege: { nom: 'Siège du client', droits: { prix: 1, equipe: 3 } },
};

export const PROFILS_RECYCLERIE = {
  responsable: { nom: 'Responsable', droits: { equipe: 3, matiere: 3 } },
  acheteur: { nom: 'Acheteur', droits: { matiere: 2 } },
};

/** Ce qu'une organisation peut être, ses profils, et celui de la personne qui l'inscrit. */
export const ROLES = {
  loueur: { nom: 'Loueur de bennes', profils: PROFILS, premier: 'patron' },
  chantier: { nom: 'Entreprise de chantier', profils: PROFILS_CLIENT, premier: 'siege' },
  recyclerie: { nom: 'Recyclerie ou acheteur de matière', profils: PROFILS_RECYCLERIE, premier: 'responsable' },
};

export function droitsDe(utilisateur) {
  const table = ROLES[utilisateur.role]?.profils ?? {};
  const droits = Object.fromEntries(DOMAINES.map(d => [d, 0]));
  for (const p of utilisateur.profils)
    for (const [d, n] of Object.entries(table[p]?.droits ?? {})) droits[d] = Math.max(droits[d], n);
  // Tant qu'un loueur gère les accès de ce client, le client ne les gère pas.
  if (utilisateur.gerant) droits.equipe = 0;
  return droits;
}
