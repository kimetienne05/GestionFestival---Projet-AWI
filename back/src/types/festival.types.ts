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
  estArchive: boolean; // simple étiquette : le festival reste visible et modifiable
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

/** Une zone tarifaire à créer (POST /festivals). Montants en chaîne décimale (DAT, tableau 3). */

export interface NouvelleZone {
  nom: string;
  capacite: number;
  prixTable: string;             // "120.00"
  prixM2?: string;               // absent : prix de la table / 4,5 (calculé par le service)
  remisePrecommandePct: number;  // 0 à 100
  dateLimiteRemise: string | null;
}

/**
 * Festival à créer (POST /festivals, administrateur).
 * Sans copieDe : surface, taille de table, prix du repas et zones sont donnés.
 * Avec copieDe : ces paramètres sont repris du festival source (règle « Copie d'un festival »),
 * sauf ceux qui sont donnés ; les zones, elles, sont toujours reprises de la source.
 */

export interface NouveauFestival {
  nom: string;
  lieu: string;
  dateDebut: string;
  dateFin: string;
  surfaceTotaleM2?: number;
  tailleTableM2?: number;
  prixRepas?: string | null;     // null : le festival ne propose pas de repas
  zones?: NouvelleZone[];
  copieDe?: number;
}

/**
 * Zone tarifaire détaillée (GET /festivals/:id/zones-tarifaires, compte connecté) :
 * prix et remise en plus de la forme publique (annexe G : « prix et remise dès le niveau membre »).
 */
export interface ZoneTarifaire extends ZonePublique {
  prixTable: string;
  prixM2: string;
  remisePrecommandePct: number;
  dateLimiteRemise: string | null;
  nbReservations: number;   // réservations ayant des tables dans la zone, quel que soit leur statut : la zone n'est supprimable qu'à 0
}

/**
 * Festival détaillé (GET /festivals/:id avec un compte connecté, réponse de PUT /festivals/:id) :
 * paramètres du festival en plus de la forme publique. Le visiteur n'en reçoit que la forme publique (ADR-002).
 */
export interface FestivalDetaille extends FestivalPublic {
  surfaceTotaleM2: number;
  tailleTableM2: number;
  prixRepas: string | null;      // null : pas de repas pour ce festival
}

/** Archivage d'un festival (PATCH /festivals/:id/archivage, administrateur). */
export interface Archivage {
  estArchive: boolean;
}

/**
 * Festival modifié (PUT /festivals/:id, administrateur) : remplacement complet des informations
 * et des paramètres. Les zones tarifaires se modifient par leurs propres routes.
 */
export interface FestivalModifie {
  nom: string;
  lieu: string;
  dateDebut: string;
  dateFin: string;
  surfaceTotaleM2: number;
  tailleTableM2: number;
  prixRepas: string | null;
}
