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

/** Compte géré par l'administrateur (GET /utilisateurs, ADR-013). Jamais de mot de passe dans une réponse. */

export interface Compte {
  id: number;
  login: string;
  niveau: Niveau;
  estTresorier: boolean;
  actif: boolean; // faux : le compte ne peut plus se connecter, son historique est gardé
}

/** Compte à modifier (PUT /utilisateurs/:id, administrateur). */

export type CompteModifie = Pick<Compte, 'login' | 'niveau' | 'estTresorier'>;

/** Compte à créer (POST /utilisateurs, administrateur). */

export type NouveauCompte = CompteModifie & { motDePasse: string };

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
  estArchive: boolean; // étiquette : caché au visiteur, toujours visible et modifiable avec un compte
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

/** Zone du plan à créer ou à modifier (POST, PUT /festivals/:id/zones-plan, administrateur). */

export interface NouvelleZonePlan {
  nom: string;
  nbTables: number;
  zoneTarifaireId: number; // zone tarifaire du même festival
}

/** Zone du plan : emplacement où l'on place les jeux (GET /festivals/:id/zones-plan). */

export interface ZonePlan extends NouvelleZonePlan {
  id: number;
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

/**
 * Structure (GET /structures, GET /structures/:id ; table structure, ADR-011).
 * Une même structure peut cumuler plusieurs rôles (éditeur, distributeur, exposant).
 */

export interface Structure {
  id: number;
  nom: string;
  email: string | null;
  telephone: string | null;
  adresse: string | null;
  ville: string | null;
  pays: string | null;
  logoUrl: string | null;
  estEditeur: boolean;
  estDistributeur: boolean;
  estExposant: boolean;
  estAssociation: boolean; // une seule structure : l'association elle-même
  /** Posé quand un chèque est refusé (Q9) ; envoyé au commercial, à l'administrateur et au trésorier. */
  clientDouteux?: boolean;
}

/** Structure à créer ou à modifier (POST /structures, PUT /structures/:id, commercial). */

export type StructureSaisie = Omit<Structure, 'id' | 'estAssociation' | 'clientDouteux'>;

/** Personne à contacter chez une structure (GET /structures/:id/contacts ; Q9). */

export interface Contact {
  id: number;
  structureId: number;
  nom: string;
  prenom: string | null;
  telMobile: string | null;
  telFixe: string | null;
  fonction: string | null;
  email: string | null;
}

/** Contact à créer ou à modifier (POST, PUT /structures/:id/contacts…, commercial). */

export type ContactSaisi = Omit<Contact, 'id' | 'structureId'>;

/** Étapes du workflow d'une réservation (ADR-009). */

export type StatutReservation =
  | 'pas_contacte'
  | 'contacte'
  | 'discussion'
  | 'sera_absent'
  | 'considere_absent'
  | 'present'
  | 'annulee';

/** Réservation validée, sans information commerciale : ce que reçoivent les rôles inférieurs (ADR-002). */

export interface ReservationPublique {
  id: number;
  festivalId: number;
  exposant: { id: number; nom: string };
  zones: { zoneId: number; nom: string; nbTables: number }[];
}

/** Forme complète (commercial, administrateur, trésorier) ; seulement les champs utilisés ici. */

export interface ReservationComplete extends ReservationPublique {
  statut: StatutReservation;
  aRembourser: boolean; // une facture payée puis annulée attend son remboursement
  prix: { total: string };
}

/** Réponse de PATCH /reservations/:id/annulation : chaque facture annulée avec son avoir. */

export interface AnnulationReservation {
  reservation: ReservationComplete;
  annulations: { facture: { numero: string }; avoir: { numero: string } }[];
}

/** Facture ou avoir (GET /reservations/:id/factures, ADR-014) ; seulement les champs utilisés ici. */

export interface Facture {
  id: number;
  type: 'facture' | 'avoir';
  numero: string;
  statut: 'emise' | 'annulee' | 'a_rembourser' | 'remboursee';
}

/** Pièces d'une réservation ; un reste à payer négatif est une somme à rendre à l'exposant. */

export interface FacturesReservation extends Liste<Facture> {
  resteAPayer: string;
}


/** Jeu présenté sur un festival (GET /festivals/:id/jeux, BF20). */
export interface JeuFestival {
  id: number; // ligne de réservation : un même jeu peut être présenté par deux exposants
  jeuId: number;
  nom: string;
  auteurs: string | null;
  editeur: { id: number; nom: string };
  zonePlan: { id: number; nom: string } | null; // null : jeu pas encore placé
}
