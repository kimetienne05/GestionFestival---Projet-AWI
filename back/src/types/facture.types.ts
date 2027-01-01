export type TypePiece = 'facture' | 'avoir';
export type StatutFacture = 'emise' | 'annulee' | 'a_rembourser' | 'remboursee';

/** Une ligne à facturer, recopiée de la réservation. Montants en chaîne décimale (DAT, tableau 3). */
export interface LigneAFacturer {
  libelle: string;
  quantite: number;
  prixUnitaire: string;
  montant: string;
}

/** Ligne figée d'une pièce émise (ADR-007). La quantité est en chaîne décimale, comme en base. */
export interface LigneFacture {
  libelle: string;
  quantite: string;
  prixUnitaire: string;
  montant: string;
}

/** Une pièce émise : son contenu ne change plus, seuls son statut et ses dates évoluent. */
export interface Facture {
  id: number;
  type: TypePiece;
  numero: string;
  reservationId: number;
  /** Avoir : la facture qu'il annule. Facture : null. */
  avoirDeId: number | null;
  /** Facture de correction : la facture annulée qu'elle remplace, sinon null. */
  remplaceId: number | null;
  /** Coordonnées de l'exposant au moment de l'émission. */
  exposant: { nom: string; adresse: string | null };
  lignes: LigneFacture[];
  montantTotal: string;
  statut: StatutFacture;
  emiseLe: Date;
  annuleeLe: Date | null;
  rembourseeLe: Date | null;
}

/** Pièces d'une réservation et ce qu'il reste à payer (négatif : à rembourser à l'exposant). */
export interface FacturesReservation {
  elements: Facture[];
  total: number;
  resteAPayer: string;
}

/** Résultat d'une annulation : la facture, avec son nouveau statut, et l'avoir qui l'annule. */
export interface Annulation {
  facture: Facture;
  avoir: Facture;
}
