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
  creeLe: string;    // horodatage ISO : sert à choisir le festival courant par défaut (le dernier créé)
  zones: ZoneDisponibilite[];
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
