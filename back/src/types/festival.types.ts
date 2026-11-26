/**
 * Forme PUBLIQUE d'un festival (GET /api/v1/festivals) : ce que voit aussi le visiteur sans compte.
 * Construite par liste blanche (ADR-002) : aucun prix, aucune remise, aucun prix de repas.
 */
export interface ZonePublique {
  id: number;
  nom: string;
  capacite: number;
  tablesRestantes: number;
}

export interface FestivalPublic {
  id: number;
  nom: string;
  lieu: string;
  dateDebut: string; // AAAA-MM-JJ
  dateFin: string;
  creeLe: string;    // horodatage ISO 8601, en UTC
  zones: ZonePublique[];
}

/** Pagination demandée par le client (DAT, tableau 3). */
export interface Pagination {
  page: number;
  taille: number;
}

/** Réponse paginée (DAT, tableau 3). */
export interface Liste<T> {
  elements: T[];
  total: number;
}
