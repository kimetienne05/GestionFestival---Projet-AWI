import type { Annulation } from './facture.types.js';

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

/** Une zone demandée par l'utilisateur : en tables, ou en m² (convertis en tables par le service). */
export type ZoneSaisie =
  { zoneId: number; nbTables: number } | { zoneId: number; surfaceM2: string };

/**
 * Étapes que le commercial choisit lui-même. « annulee » n'y est pas : l'annulation touche aussi
 * les factures et a sa propre route (#83). « Facturé » et « payé » se déduisent des factures.
 */
export type StatutSaisi =
  'pas_contacte' | 'contacte' | 'discussion' | 'sera_absent' | 'considere_absent' | 'present';

/** Suivi de la liste des jeux de l'exposant (BF18) : dates AAAA-MM-JJ, null tant que ce n'est pas fait. */
export interface SuiviJeux {
  listeJeuxDemandeeLe: string | null;
  listeJeuxObtenueLe: string | null;
  jeuxRecusLe: string | null;
}

/** Remises accordées par le commercial : l'une ou l'autre, jamais les deux (pas de cumul, Q19). */
export interface Remises {
  tablesOffertes: number;
  /** Montant retiré du total, en chaîne décimale. */
  remiseMontant: string;
}

/** Ce que le commercial peut modifier (PUT). Statut et repas ont leurs propres routes. */
export interface ReservationSaisie extends SuiviJeux, Remises {
  zones: ZoneSaisie[];
  /** Date de réservation, AAAA-MM-JJ : elle donne droit au prix de précommande. */
  reserveeLe: string | null;
  exposantSeDeplace: boolean;
  animationParAssociation: boolean;
  notes: string | null;
}

/** Ouverture d'un dossier (POST) : le festival et l'exposant ne changent plus ensuite. */
export interface NouvelleReservation extends ReservationSaisie {
  festivalId: number;
  exposantId: number;
}

/** Une ligne du prix. Montants en chaîne décimale (DAT, tableau 3). */
export interface LignePrix {
  zoneId: number;
  nom: string;
  nbTables: number;
  /** Prix d'une table, remise de précommande déduite. */
  prixUnitaire: string;
  montant: string;
}

export interface PrixReservation {
  lignes: LignePrix[];
  tables: string;
  repas: string;
  /** Montant déduit : tables offertes ou remise sur le total. La précommande est déjà dans les lignes. */
  remise: string;
  total: string;
}

/** Forme complète : commercial, administrateur et trésorier seulement (ADR-002). */
export interface ReservationComplete extends SuiviJeux, Remises {
  id: number;
  festivalId: number;
  exposant: { id: number; nom: string };
  statut: string;
  /** Dernier changement de statut ; null s'il n'a jamais changé. */
  statutModifieLe: Date | null;
  /** Étiquette « à rembourser » : une facture payée puis annulée attend le remboursement du trésorier. */
  aRembourser: boolean;
  facturable: boolean;
  zones: { zoneId: number; nom: string; nbTables: number; surfaceM2: string | null }[];
  reserveeLe: string | null;
  exposantSeDeplace: boolean;
  animationParAssociation: boolean;
  notes: string | null;
  valideeLe: Date | null;
  creeLe: Date;
  modifieeLe: Date;
  prix: PrixReservation;
}

/** Résultat d'une annulation : la réservation, et chaque facture annulée avec son avoir. */
export interface AnnulationReservation {
  reservation: ReservationComplete;
  annulations: Annulation[];
}

/**
 * Forme publique d'une réservation validée, pour les autres rôles (ADR-002). Liste blanche : ni prix,
 * ni remise, ni note, ni statut, ni date commerciale. Les jeux se lisent par /reservations/:id/jeux.
 */
export interface ReservationPublique {
  id: number;
  festivalId: number;
  exposant: { id: number; nom: string };
  zones: { zoneId: number; nom: string; nbTables: number }[];
}

export type TriReservation = 'exposant' | 'statut' | 'creeLe';

export interface FiltreReservations {
  festivalId: number;
  page: number;
  taille: number;
  tri: TriReservation;
  ordre: 'asc' | 'desc';
}
