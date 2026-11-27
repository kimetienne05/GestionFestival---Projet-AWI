/**
 * Types des échanges avec l'API (/api/v1), alignés sur le back-end et le DAT :
 * - profil : réponse de POST /auth/connexion et GET /auth/moi (back/src/controleurs/auth.controleur.ts) ;
 * - festivals : forme publique de GET /festivals (DAT, annexe G ; tables festival et zone_tarifaire).
 * JSON en camelCase ; dates au format ISO 8601 (DAT, tableau 3).
 */

/** Niveau hiérarchique d'un compte (ADR-001, ADR-013). */

export type Niveau = 1 | 2 | 3 | 4 | 5;

/** Libellé de chaque niveau, pour l'affichage. */

export const NOMS_NIVEAUX: Record<Niveau, string> = {
  1: 'Membre de l’organisation',
  2: 'Gestionnaire de jeux',
  3: 'Gestionnaire de plan',
  4: 'Commercial',
  5: 'Administrateur',
};

/** Profil du compte connecté. Le jeton n'en fait jamais partie : il reste dans le cookie HttpOnly. */

export interface Profil {
  id: number;
  login: string;
  niveau: Niveau;
  tresorier: boolean;
}

/** Disponibilité d'une zone tarifaire, sans prix ni remise : forme publique visible du visiteur. */

export interface ZoneDisponibilite {
  id: number;
  nom: string;
  capacite: number;
  tablesRestantes: number;
}

/** Festival tel que renvoyé par GET /festivals (forme publique). */

export interface Festival {
  id: number;
  nom: string;
  lieu: string;
  dateDebut: string; // AAAA-MM-JJ
  dateFin: string;
  creeLe: string; // horodatage ISO : sert à choisir le festival courant par défaut (le dernier créé)
  estArchive: boolean; // simple étiquette : le festival reste visible et modifiable
  zones: ZoneDisponibilite[];
}

/** Zone tarifaire à créer (POST /festivals). Montants en chaîne décimale : "120.50". */

export interface NouvelleZone {
  nom: string;
  capacite: number;
  prixTable: string;
  prixM2?: string; // absent : l'API prend le prix de la table / 4,5
  remisePrecommandePct: number;
  dateLimiteRemise: string | null;
}

/** Zone tarifaire détaillée (GET /festivals/:id/zones-tarifaires, compte connecté). */

export interface ZoneTarifaire extends ZoneDisponibilite {
  prixTable: string;
  prixM2: string;
  remisePrecommandePct: number;
  dateLimiteRemise: string | null;
  nbReservations: number; // la zone n'est supprimable que sans réservation
}

/**
 * Festival à créer (POST /festivals, administrateur).
 * Avec copieDe, le paramétrage et les zones sont repris du festival source (règle « Copie d'un festival »).
 */

export interface NouveauFestival {
  nom: string;
  lieu: string;
  dateDebut: string;
  dateFin: string;
  surfaceTotaleM2?: number;
  tailleTableM2?: number;
  prixRepas?: string | null; // null : pas de repas pour ce festival
  zones?: NouvelleZone[];
  copieDe?: number;
}

/** Festival détaillé (GET /festivals/:id avec un compte connecté, réponse de PUT /festivals/:id). */

export interface FestivalDetaille extends Festival {
  surfaceTotaleM2: number;
  tailleTableM2: number;
  prixRepas: string | null; // null : pas de repas pour ce festival
}

/** Festival modifié (PUT /festivals/:id, administrateur) : tous les champs, sans les zones. */

export interface FestivalModifie {
  nom: string;
  lieu: string;
  dateDebut: string;
  dateFin: string;
  surfaceTotaleM2: number;
  tailleTableM2: number;
  prixRepas: string | null;
}

/** Réponse paginée de l'API. */

export interface Liste<T> {
  elements: T[];
  total: number;
}

/** Corps d'une erreur renvoyée par l'API. */

export interface ErreurApi {
  code: string;
  message: string;
  details?: unknown;
}
