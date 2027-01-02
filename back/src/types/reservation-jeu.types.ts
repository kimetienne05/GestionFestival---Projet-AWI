/** Ligne demandée par PUT /reservations/:id/jeux. */
export interface JeuDemande {
  jeuId: number;
  nbExemplaires: number;
  partTable: number; // tables allouées à la ligne ; 0.5 : table partagée
  zonePlanId: number | null; // null : pas encore placé
}

/** Jeu présenté par une réservation, tel que renvoyé par l'API. */
export interface JeuReserve extends JeuDemande {
  nom: string;
  zonePlanNom: string | null;
}
