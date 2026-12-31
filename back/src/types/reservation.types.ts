/** Tables demandées dans une zone tarifaire. Une zone apparaît au plus une fois par réservation. */
export interface DemandeZone {
  zoneId: number;
  nbTables: number;
  /** Surface d'origine en m² (chaîne décimale) si la demande était en m², sinon null. */
  surfaceM2: string | null;
}

/** Place insuffisante : ce qui est demandé, et ce que la réservation peut avoir au plus. */
export interface PlaceInsuffisante {
  tablesDemandees: number;
  tablesRestantes: number;
}

/** Champ `details` de l'erreur 409 CAPACITE_DEPASSEE. */
export interface DetailsCapacite {
  /** Toutes les zones trop pleines, pas seulement la première. */
  zones: (PlaceInsuffisante & { id: number; nom: string })[];
  /** Renseigné si c'est l'espace total du festival qui manque. */
  festival: PlaceInsuffisante | null;
}
