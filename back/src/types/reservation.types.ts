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

/** Remises accordées par le commercial : l'une ou l'autre, jamais les deux (pas de cumul, Q19). */
export interface Remises {
  tablesOffertes: number;
  /** Montant retiré du total, en chaîne décimale. */
  remiseMontant: string;
}

/** Ce que le commercial peut modifier (PUT). Statut et repas ont leurs propres routes. */
export interface ReservationSaisie extends Remises {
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
export interface ReservationComplete extends Remises {
  id: number;
  festivalId: number;
  exposant: { id: number; nom: string };
  statut: string;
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

export type TriReservation = 'exposant' | 'statut' | 'creeLe';

export interface FiltreReservations {
  festivalId: number;
  page: number;
  taille: number;
  tri: TriReservation;
  ordre: 'asc' | 'desc';
}
