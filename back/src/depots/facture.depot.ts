import type { Executeur } from '../db/pool.js';
import type { LigneAFacturer, StatutFacture, TypePiece } from '../types/facture.types.js';

export interface LignePiece {
  id: number;
  type: TypePiece;
  numero: string;
  reservation_id: number;
  avoir_de_id: number | null;
  remplace_id: number | null;
  exposant_nom: string;
  exposant_adresse: string | null;
  montant_total: string;
  statut: StatutFacture;
  emise_le: Date;
  annulee_le: Date | null;
  remboursee_le: Date | null;
}

export interface LigneDePiece {
  facture_id: number;
  libelle: string;
  quantite: string;
  prix_unitaire: string;
  montant: string;
}

const SELECTION_PIECE = `SELECT id, type, numero, reservation_id, avoir_de_id, remplace_id,
       exposant_nom, exposant_adresse, montant_total::text AS montant_total, statut, emise_le, annulee_le, remboursee_le
  FROM facture`;

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerFactureDepot(db: Executeur) {
  return {
    async reservationExiste(reservationId: number): Promise<boolean> {
      const res = await db.query('SELECT 1 FROM reservation WHERE id = $1', [reservationId]);
      return res.rows.length > 0;
    },

    /** Factures et avoirs d'une réservation, dans l'ordre d'émission. */
    async listerParReservation(reservationId: number): Promise<LignePiece[]> {
      const res = await db.query<LignePiece>(
        `${SELECTION_PIECE} WHERE reservation_id = $1 ORDER BY id`,
        [reservationId],
      );
      return res.rows;
    },

    async trouverParId(id: number): Promise<LignePiece | null> {
      const res = await db.query<LignePiece>(`${SELECTION_PIECE} WHERE id = $1`, [id]);
      return res.rows[0] ?? null;
    },

    /** Lignes de plusieurs pièces, en une seule requête. */
    async listerLignes(factureIds: number[]): Promise<LigneDePiece[]> {
      if (factureIds.length === 0) return [];
      const res = await db.query<LigneDePiece>(
        `SELECT facture_id, libelle, quantite::text AS quantite,
                prix_unitaire::text AS prix_unitaire, montant::text AS montant
           FROM facture_ligne
          WHERE facture_id = ANY ($1::int[])
          ORDER BY facture_id, id`,
        [factureIds],
      );
      return res.rows;
    },

    /** Numéro de la facture en cours de la réservation (ni annulée, ni à rembourser), ou null. */
    async trouverNumeroEnCours(reservationId: number): Promise<string | null> {
      const res = await db.query<{ numero: string }>(
        `SELECT numero FROM facture
          WHERE reservation_id = $1 AND type = 'facture' AND statut = 'emise'
          LIMIT 1`,
        [reservationId],
      );
      return res.rows[0]?.numero ?? null;
    },

    /** Dernière facture annulée de la réservation que rien ne remplace encore, ou null. */
    async trouverARemplacer(reservationId: number): Promise<number | null> {
      const res = await db.query<{ id: number }>(
        `SELECT f.id FROM facture f
          WHERE f.reservation_id = $1 AND f.type = 'facture' AND f.statut <> 'emise'
            AND NOT EXISTS (SELECT 1 FROM facture n WHERE n.remplace_id = f.id)
          ORDER BY f.id DESC
          LIMIT 1`,
        [reservationId],
      );
      return res.rows[0]?.id ?? null;
    },

    /**
     * Reste à payer : factures + avoirs (négatifs) - paiements encaissés. Un chèque refusé ne compte
     * pas, ni les paiements d'une facture remboursée : cet argent a été rendu.
     */
    async calculerResteAPayer(reservationId: number): Promise<string> {
      const res = await db.query<{ reste: string }>(
        `SELECT (COALESCE((SELECT SUM(montant_total) FROM facture WHERE reservation_id = $1), 0)
               - COALESCE((SELECT SUM(p.montant) FROM paiement p
                             JOIN facture f ON f.id = p.facture_id
                            WHERE f.reservation_id = $1 AND p.statut = 'encaisse'
                              AND f.statut <> 'remboursee'), 0)
                )::numeric(12,2)::text AS reste`,
        [reservationId],
      );
      return res.rows[0]!.reste;
    },

    /** Verrouille une pièce avant de changer son statut ; faux si elle n'existe pas. */
    async verrouiller(id: number): Promise<boolean> {
      const res = await db.query('SELECT 1 FROM facture WHERE id = $1 FOR UPDATE', [id]);
      return res.rows.length > 0;
    },

    /** Verrouille les factures en cours d'une réservation, et renvoie leurs identifiants. */
    async verrouillerEnCours(reservationId: number): Promise<number[]> {
      const res = await db.query<{ id: number }>(
        `SELECT id FROM facture
          WHERE reservation_id = $1 AND type = 'facture' AND statut = 'emise'
          ORDER BY id
            FOR UPDATE`,
        [reservationId],
      );
      return res.rows.map((f) => f.id);
    },

    async aUnPaiementEncaisse(factureId: number): Promise<boolean> {
      const res = await db.query(
        `SELECT 1 FROM paiement WHERE facture_id = $1 AND statut = 'encaisse' LIMIT 1`,
        [factureId],
      );
      return res.rows.length > 0;
    },

    /** Crée l'avoir d'une facture : même contenu, montants opposés (ADR-014) ; renvoie son identifiant. */
    async insererAvoir(factureId: number, numero: string, creeePar: number): Promise<number> {
      const res = await db.query<{ id: number }>(
        `INSERT INTO facture (type, reservation_id, avoir_de_id, numero, exposant_nom,
                              exposant_adresse, montant_total, creee_par)
         SELECT 'avoir', reservation_id, id, $2, exposant_nom, exposant_adresse, -montant_total, $3
           FROM facture
          WHERE id = $1
         RETURNING id`,
        [factureId, numero, creeePar],
      );
      const avoirId = res.rows[0]!.id;
      await db.query(
        `INSERT INTO facture_ligne (facture_id, libelle, quantite, prix_unitaire, montant)
         SELECT $2, libelle, quantite, -prix_unitaire, -montant
           FROM facture_ligne
          WHERE facture_id = $1
          ORDER BY id`,
        [factureId, avoirId],
      );
      return avoirId;
    },

    async marquerAnnulee(id: number, statut: 'annulee' | 'a_rembourser'): Promise<void> {
      await db.query('UPDATE facture SET statut = $2, annulee_le = now() WHERE id = $1', [
        id,
        statut,
      ]);
    },

    async marquerRemboursee(id: number): Promise<void> {
      await db.query(
        `UPDATE facture SET statut = 'remboursee', remboursee_le = now() WHERE id = $1`,
        [id],
      );
    },

    /**
     * Prend le numéro suivant, commun aux factures et aux avoirs (ADR-014). La ligne du compteur
     * reste verrouillée jusqu'à la fin de la transaction : si elle échoue, le numéro n'est pas perdu.
     */
    async prendreNumero(): Promise<number> {
      const res = await db.query<{ dernier_numero: number }>(
        `UPDATE compteur_piece SET dernier_numero = dernier_numero + 1
         RETURNING dernier_numero`,
      );
      return res.rows[0]!.dernier_numero;
    },

    /** Crée une facture en figeant le nom et l'adresse de l'exposant ; renvoie son identifiant. */
    async inserer(
      reservationId: number,
      numero: string,
      montantTotal: string,
      creeePar: number,
      remplaceId: number | null,
    ): Promise<number> {
      const res = await db.query<{ id: number }>(
        `INSERT INTO facture (reservation_id, numero, exposant_nom, exposant_adresse,
                              montant_total, creee_par, remplace_id)
         SELECT r.id, $2, s.nom,
                NULLIF(left(concat_ws(', ', NULLIF(s.adresse, ''), NULLIF(s.ville, ''),
                                      NULLIF(s.pays, '')), 255), ''),
                $3, $4, $5
           FROM reservation r
           JOIN structure s ON s.id = r.exposant_id
          WHERE r.id = $1
         RETURNING id`,
        [reservationId, numero, montantTotal, creeePar, remplaceId],
      );
      return res.rows[0]!.id;
    },

    async insererLignes(factureId: number, lignes: LigneAFacturer[]): Promise<void> {
      for (const l of lignes) {
        await db.query(
          `INSERT INTO facture_ligne (facture_id, libelle, quantite, prix_unitaire, montant)
           VALUES ($1, $2, $3, $4, $5)`,
          [factureId, l.libelle, l.quantite, l.prixUnitaire, l.montant],
        );
      }
    },
  };
}

export type FactureDepot = ReturnType<typeof creerFactureDepot>;
