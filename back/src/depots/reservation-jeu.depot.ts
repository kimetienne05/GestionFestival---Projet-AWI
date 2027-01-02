import type { Executeur } from '../db/pool.js';
import type { JeuDemande, JeuReserve } from '../types/reservation-jeu.types.js';
import { STATUTS_SANS_TABLES } from './festival.depot.js';

export interface DossierReservation {
  festivalId: number;
  validee: boolean;
  statut: string;
}

export interface TablesReservees {
  zoneTarifaireId: number;
  nbTables: number;
}

export interface ZonePlanOccupee {
  id: number;
  nom: string;
  zoneTarifaireId: number;
  nbTables: number;
  tablesPrises: number; // par les autres réservations actives
}

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerReservationJeuDepot(db: Executeur) {
  return {
    /** Réservation avec son statut effectif (ADR-009), ou null si elle n'existe pas. */
    async trouverReservation(id: number): Promise<DossierReservation | null> {
      const res = await db.query<DossierReservation>(
        `SELECT festival_id AS "festivalId", validee_le IS NOT NULL AS validee,
                statut_effectif AS statut
           FROM v_reservation_statut WHERE id = $1`,
        [id],
      );
      return res.rows[0] ?? null;
    },

    async listerTablesReservees(reservationId: number): Promise<TablesReservees[]> {
      const res = await db.query<TablesReservees>(
        `SELECT zone_tarifaire_id AS "zoneTarifaireId", nb_tables AS "nbTables"
           FROM reservation_zone WHERE reservation_id = $1`,
        [reservationId],
      );
      return res.rows;
    },

    /**
     * Zones du plan du festival, avec les tables prises par les autres réservations.
     * Seuls les jeux d'une même réservation partagent une table (Q17) : on arrondit
     * donc à la table supérieure pour chaque réservation.
     */
    async listerZonesPlan(festivalId: number, reservationId: number): Promise<ZonePlanOccupee[]> {
      const res = await db.query<ZonePlanOccupee>(
        `SELECT z.id, z.nom, z.zone_tarifaire_id AS "zoneTarifaireId", z.nb_tables AS "nbTables",
                COALESCE((
                  SELECT SUM(o.tables)
                    FROM (SELECT CEIL(SUM(rj.part_table)) AS tables
                            FROM reservation_jeu rj
                            JOIN v_reservation_statut v ON v.id = rj.reservation_id
                           WHERE rj.zone_plan_id = z.id AND v.id <> $2
                             AND v.statut_effectif <> ALL ($3::text[])
                           GROUP BY rj.reservation_id) o
                ), 0)::int AS "tablesPrises"
           FROM zone_plan z
          WHERE z.festival_id = $1`,
        [festivalId, reservationId, [...STATUTS_SANS_TABLES]],
      );
      return res.rows;
    },

    async compterJeuxExistants(ids: number[]): Promise<number> {
      const res = await db.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM jeu WHERE id = ANY ($1::int[])',
        [ids],
      );
      return res.rows[0]!.total;
    },

    async listerParReservation(reservationId: number): Promise<JeuReserve[]> {
      const res = await db.query<JeuReserve>(
        `SELECT rj.jeu_id AS "jeuId", j.nom, rj.nb_exemplaires AS "nbExemplaires",
                rj.part_table::float8 AS "partTable", rj.zone_plan_id AS "zonePlanId",
                z.nom AS "zonePlanNom"
           FROM reservation_jeu rj
           JOIN jeu j ON j.id = rj.jeu_id
           LEFT JOIN zone_plan z ON z.id = rj.zone_plan_id
          WHERE rj.reservation_id = $1
          ORDER BY j.nom, j.id`,
        [reservationId],
      );
      return res.rows;
    },

    /** Remplace toute la liste et date la modification ; à appeler dans une transaction. */
    async remplacer(reservationId: number, jeux: JeuDemande[]): Promise<void> {
      await db.query('DELETE FROM reservation_jeu WHERE reservation_id = $1', [reservationId]);
      for (const jeu of jeux) {
        await db.query(
          `INSERT INTO reservation_jeu
                  (reservation_id, jeu_id, nb_exemplaires, part_table, zone_plan_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [reservationId, jeu.jeuId, jeu.nbExemplaires, jeu.partTable, jeu.zonePlanId],
        );
      }
      await db.query('UPDATE reservation SET modifiee_le = now() WHERE id = $1', [reservationId]);
    },
  };
}
