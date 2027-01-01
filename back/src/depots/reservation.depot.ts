import type { Executeur } from '../db/pool.js';
import type { DemandeZone } from '../types/reservation.types.js';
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

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerReservationDepot(db: Executeur) {
  return {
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
