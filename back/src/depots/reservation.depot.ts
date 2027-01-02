import type { Executeur } from '../db/pool.js';
import type {
  DemandeZone,
  FiltreReservations,
  NouvelleReservation,
  ReservationSaisie,
  StatutSaisi,
  TriReservation,
} from '../types/reservation.types.js';
import { STATUTS_SANS_TABLES } from './festival.depot.js';

/** Occupation d'une zone, vue depuis une réservation. */
export interface LigneOccupation {
  zone_id: number;
  nom: string;
  capacite: number;
  /** Tables prises par les autres réservations actives. */
  tables_autres: number;
  /** Tables que cette réservation occupe déjà (0 si elle est annulée ou absente). */
  tables_actuelles: number;
}

export interface LigneReservation {
  id: number;
  festival_id: number;
  exposant_id: number;
  exposant_nom: string;
  statut_effectif: string;
  statut_modifie_le: Date | null;
  a_rembourser: boolean;
  facturable: boolean;
  reservee_le: string | null;
  exposant_se_deplace: boolean;
  animation_par_association: boolean;
  notes: string | null;
  liste_jeux_demandee_le: string | null;
  liste_jeux_obtenue_le: string | null;
  jeux_recus_le: string | null;
  tables_offertes: number;
  remise_montant: string;
  validee_le: Date | null;
  cree_le: Date;
  modifiee_le: Date;
}

/** Tables d'une réservation dans une zone, avec les prix de cette zone. */
export interface LigneZoneReservee {
  reservation_id: number;
  zone_id: number;
  nom: string;
  nb_tables: number;
  surface_m2: string | null;
  prix_table: string;
  remise_precommande_pct: string;
  date_limite_remise: string | null;
}

/** Vrai si une facture annulée de la réservation attend son remboursement : déduit des factures. */
const A_REMBOURSER =
  "EXISTS (SELECT 1 FROM facture f WHERE f.reservation_id = v.id AND f.statut = 'a_rembourser')";

/** Le statut est lu dans la vue v_reservation_statut (ADR-009). */
const SELECTION_RESERVATION = `SELECT v.id, v.festival_id, v.exposant_id, s.nom AS exposant_nom,
       v.statut_effectif, v.statut_modifie_le, v.facturable, ${A_REMBOURSER} AS a_rembourser,
       to_char(v.reservee_le, 'YYYY-MM-DD') AS reservee_le,
       v.exposant_se_deplace, v.animation_par_association, v.notes,
       to_char(v.liste_jeux_demandee_le, 'YYYY-MM-DD') AS liste_jeux_demandee_le,
       to_char(v.liste_jeux_obtenue_le, 'YYYY-MM-DD') AS liste_jeux_obtenue_le,
       to_char(v.jeux_recus_le, 'YYYY-MM-DD') AS jeux_recus_le,
       v.tables_offertes, v.remise_montant::text AS remise_montant,
       v.validee_le, v.cree_le, v.modifiee_le
  FROM v_reservation_statut v
  JOIN structure s ON s.id = v.exposant_id`;

/** Critères ORDER BY autorisés : des textes fixes, jamais le texte reçu. v.id rend l'ordre stable. */
const TRIS: Record<TriReservation, Record<'asc' | 'desc', string>> = {
  exposant: {
    asc: 'lower(s.nom) ASC, v.id',
    desc: 'lower(s.nom) DESC, v.id',
  },
  statut: {
    asc: 'v.statut_effectif ASC, lower(s.nom), v.id',
    desc: 'v.statut_effectif DESC, lower(s.nom), v.id',
  },
  creeLe: {
    asc: 'v.cree_le ASC, v.id',
    desc: 'v.cree_le DESC, v.id',
  },
};

/**
 * Limite aux réservations visibles de tous les comptes (ADR-002) : validées, ni annulées ni absentes.
 * $2 : true pour appliquer la limite ; $3 : statuts sans tables.
 */
const SEULEMENT_PUBLIQUES =
  '(NOT $2::boolean OR (v.validee_le IS NOT NULL AND v.statut_effectif <> ALL ($3::text[])))';

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerReservationDepot(db: Executeur) {
  return {
    async compter(festivalId: number, seulementPubliques: boolean): Promise<number> {
      const res = await db.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM v_reservation_statut v
          WHERE v.festival_id = $1 AND ${SEULEMENT_PUBLIQUES}`,
        [festivalId, seulementPubliques, [...STATUTS_SANS_TABLES]],
      );
      return res.rows[0]?.total ?? 0;
    },

    /**
     * Les dossiers à rembourser d'abord, puis le tri demandé. Pas dans la liste publique : leur place
     * révélerait une information commerciale (ADR-002).
     */
    async lister(f: FiltreReservations, seulementPubliques: boolean): Promise<LigneReservation[]> {
      const res = await db.query<LigneReservation>(
        `${SELECTION_RESERVATION}
          WHERE v.festival_id = $1 AND ${SEULEMENT_PUBLIQUES}
          ORDER BY (NOT $2::boolean AND ${A_REMBOURSER}) DESC, ${TRIS[f.tri][f.ordre]}
          LIMIT $4 OFFSET $5`,
        [
          f.festivalId,
          seulementPubliques,
          [...STATUTS_SANS_TABLES],
          f.taille,
          (f.page - 1) * f.taille,
        ],
      );
      return res.rows;
    },

    async trouverParId(id: number): Promise<LigneReservation | null> {
      const res = await db.query<LigneReservation>(`${SELECTION_RESERVATION} WHERE v.id = $1`, [
        id,
      ]);
      return res.rows[0] ?? null;
    },

    /** Zones réservées de plusieurs réservations, en une seule requête. */
    async listerZonesReservees(reservationIds: number[]): Promise<LigneZoneReservee[]> {
      if (reservationIds.length === 0) return [];
      const res = await db.query<LigneZoneReservee>(
        `SELECT rz.reservation_id, z.id AS zone_id, z.nom, rz.nb_tables,
                rz.surface_m2::text AS surface_m2, z.prix_table::text AS prix_table,
                z.remise_precommande_pct::text AS remise_precommande_pct,
                to_char(z.date_limite_remise, 'YYYY-MM-DD') AS date_limite_remise
           FROM reservation_zone rz
           JOIN zone_tarifaire z ON z.id = rz.zone_tarifaire_id
          WHERE rz.reservation_id = ANY ($1::int[])
          ORDER BY rz.reservation_id, z.id`,
        [reservationIds],
      );
      return res.rows;
    },

    /** Dossier d'un exposant pour un festival, ou null s'il n'est pas encore ouvert. */
    async trouverIdParExposant(festivalId: number, exposantId: number): Promise<number | null> {
      const res = await db.query<{ id: number }>(
        'SELECT id FROM reservation WHERE festival_id = $1 AND exposant_id = $2',
        [festivalId, exposantId],
      );
      return res.rows[0]?.id ?? null;
    },

    /** Rôles d'une structure (ADR-011), ou null si elle n'existe pas. */
    async trouverRolesExposant(
      structureId: number,
    ): Promise<{ est_exposant: boolean; est_association: boolean } | null> {
      const res = await db.query<{ est_exposant: boolean; est_association: boolean }>(
        'SELECT est_exposant, est_association FROM structure WHERE id = $1',
        [structureId],
      );
      return res.rows[0] ?? null;
    },

    /** Ouvre un dossier, sans ses tables ; renvoie son identifiant. */
    async inserer(
      r: NouvelleReservation,
      createurId: number,
      facturable: boolean,
    ): Promise<number> {
      const res = await db.query<{ id: number }>(
        `INSERT INTO reservation (festival_id, exposant_id, createur_id, facturable, reservee_le,
                                  exposant_se_deplace, animation_par_association, notes,
                                  liste_jeux_demandee_le, liste_jeux_obtenue_le, jeux_recus_le,
                                  tables_offertes, remise_montant)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id`,
        [
          r.festivalId,
          r.exposantId,
          createurId,
          facturable,
          r.reserveeLe,
          r.exposantSeDeplace,
          r.animationParAssociation,
          r.notes,
          r.listeJeuxDemandeeLe,
          r.listeJeuxObtenueLe,
          r.jeuxRecusLe,
          r.tablesOffertes,
          r.remiseMontant,
        ],
      );
      return res.rows[0]!.id;
    },

    /** Modifie un dossier, sans ses tables. Validation et statut ne sont pas touchés. */
    async modifier(id: number, r: ReservationSaisie): Promise<void> {
      await db.query(
        `UPDATE reservation
            SET reservee_le = $1, exposant_se_deplace = $2, animation_par_association = $3,
                notes = $4, liste_jeux_demandee_le = $5, liste_jeux_obtenue_le = $6,
                jeux_recus_le = $7, tables_offertes = $8, remise_montant = $9, modifiee_le = now()
          WHERE id = $10`,
        [
          r.reserveeLe,
          r.exposantSeDeplace,
          r.animationParAssociation,
          r.notes,
          r.listeJeuxDemandeeLe,
          r.listeJeuxObtenueLe,
          r.jeuxRecusLe,
          r.tablesOffertes,
          r.remiseMontant,
          id,
        ],
      );
    },

    /** Change le statut et le date. Redonner le statut déjà enregistré ne change pas sa date. */
    async changerStatut(id: number, statut: StatutSaisi | 'annulee'): Promise<void> {
      await db.query(
        `UPDATE reservation
            SET statut = $1, statut_modifie_le = now(), modifiee_le = now()
          WHERE id = $2 AND statut <> $1`,
        [statut, id],
      );
    },

    /** Valide une réservation ; une réservation déjà validée garde sa première date. */
    async valider(id: number): Promise<void> {
      await db.query(
        `UPDATE reservation SET validee_le = now(), modifiee_le = now()
          WHERE id = $1 AND validee_le IS NULL`,
        [id],
      );
    },

    /** Festival d'une réservation, ou null si elle n'existe pas. */
    async trouverFestivalId(reservationId: number): Promise<number | null> {
      const res = await db.query<{ festival_id: number }>(
        'SELECT festival_id FROM reservation WHERE id = $1',
        [reservationId],
      );
      return res.rows[0]?.festival_id ?? null;
    },

    /**
     * Verrouille des zones du festival, par identifiant croissant (ADR-008) : avec un ordre fixe,
     * deux transactions ne peuvent pas s'attendre l'une l'autre. Le festival est verrouillé avant.
     * Renvoie les identifiants trouvés : il en manque si une zone n'est pas dans ce festival.
     */
    async verrouillerZones(festivalId: number, zoneIds: number[]): Promise<number[]> {
      const res = await db.query<{ id: number }>(
        `SELECT id FROM zone_tarifaire
          WHERE festival_id = $1 AND id = ANY ($2::int[])
          ORDER BY id
            FOR UPDATE`,
        [festivalId, zoneIds],
      );
      return res.rows.map((z) => z.id);
    },

    /** Nombre de tables qui tiennent dans le festival : surface / taille d'une table, arrondi en dessous. */
    async trouverTablesMaximum(festivalId: number): Promise<number> {
      const res = await db.query<{ tables: number }>(
        `SELECT floor(surface_totale_m2 / taille_table_m2)::int AS tables
           FROM festival WHERE id = $1`,
        [festivalId],
      );
      return res.rows[0]!.tables;
    },

    /**
     * Occupation de toutes les zones du festival, en séparant les tables de `reservationId`
     * (null : réservation pas encore créée). Statut lu dans la vue v_reservation_statut (ADR-009).
     */
    async listerOccupation(
      festivalId: number,
      reservationId: number | null,
    ): Promise<LigneOccupation[]> {
      const res = await db.query<LigneOccupation>(
        `SELECT z.id AS zone_id, z.nom, z.capacite,
                COALESCE(SUM(o.nb_tables) FILTER (WHERE o.reservation_id IS DISTINCT FROM $2::int), 0)::int
                  AS tables_autres,
                COALESCE(SUM(o.nb_tables) FILTER (WHERE o.reservation_id = $2::int), 0)::int
                  AS tables_actuelles
           FROM zone_tarifaire z
           LEFT JOIN (SELECT rz.zone_tarifaire_id, rz.reservation_id, rz.nb_tables
                        FROM reservation_zone rz
                        JOIN v_reservation_statut v ON v.id = rz.reservation_id
                       WHERE v.festival_id = $1 AND v.statut_effectif <> ALL ($3::text[])) o
                  ON o.zone_tarifaire_id = z.id
          WHERE z.festival_id = $1
          GROUP BY z.id
          ORDER BY z.id`,
        [festivalId, reservationId, [...STATUTS_SANS_TABLES]],
      );
      return res.rows;
    },

    /** Remplace les tables d'une réservation par celles demandées (liste vide : plus aucune table). */
    async remplacerZones(reservationId: number, demandes: DemandeZone[]): Promise<void> {
      await db.query('DELETE FROM reservation_zone WHERE reservation_id = $1', [reservationId]);
      for (const d of demandes) {
        await db.query(
          `INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables, surface_m2)
           VALUES ($1, $2, $3, $4)`,
          [reservationId, d.zoneId, d.nbTables, d.surfaceM2],
        );
      }
    },
  };
}

export type ReservationDepot = ReturnType<typeof creerReservationDepot>;
