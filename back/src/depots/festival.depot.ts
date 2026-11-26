import type { Executeur } from '../db/pool.js';

/** Ligne de la table festival, telle que lue par le dépôt (dates déjà en texte ISO). */
export interface LigneFestival {
  id: number;
  nom: string;
  lieu: string;
  date_debut: string;
  date_fin: string;
  cree_le: string;
}

/** Une zone tarifaire et le nombre de tables qui y sont prises par des réservations actives. */
export interface LigneZoneOccupee {
  id: number;
  festival_id: number;
  nom: string;
  capacite: number;
  tables_prises: number;
}

/**
 * Statuts qui libèrent leurs tables (règle « Annulation » et ADR-009) :
 * une réservation annulée ou absente ne compte plus dans l'occupation.
 */
export const STATUTS_SANS_TABLES = ['annulee', 'sera_absent', 'considere_absent'] as const;

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerFestivalDepot(db: Executeur) {
  return {
    async compter(): Promise<number> {
      const res = await db.query<{ total: number }>('SELECT count(*)::int AS total FROM festival');
      return res.rows[0]?.total ?? 0;
    },

    /** Festivals du plus récent au plus ancien (par date de création : festival courant par défaut, UC1). */
    async lister(limite: number, decalage: number): Promise<LigneFestival[]> {
      // Dates converties en texte dans la requête : pas de décalage de fuseau horaire en JavaScript.
      const res = await db.query<LigneFestival>(
        `SELECT id, nom, lieu,
                to_char(date_debut, 'YYYY-MM-DD') AS date_debut,
                to_char(date_fin, 'YYYY-MM-DD') AS date_fin,
                to_char(cree_le AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS cree_le
           FROM festival
          ORDER BY cree_le DESC, id DESC
          LIMIT $1 OFFSET $2`,
        [limite, decalage],
      );
      return res.rows;
    },

    /**
     * Zones tarifaires des festivals demandés, avec les tables prises.
     * Le statut est lu dans la vue v_reservation_statut (ADR-009) : un exposant « considéré absent »
     * libère ses tables. nb_tables est déjà le nombre de tables : une demande en m² a été
     * convertie (arrondie au-dessus) à la création de la réservation, voir tablesPourSurface.
     */
    async listerZonesOccupees(festivalIds: number[]): Promise<LigneZoneOccupee[]> {
      if (festivalIds.length === 0) return [];
      const res = await db.query<LigneZoneOccupee>(
        `SELECT z.id, z.festival_id, z.nom, z.capacite,
                COALESCE(SUM(rz.nb_tables) FILTER (WHERE v.statut_effectif <> ALL ($2::text[])), 0)::int
                  AS tables_prises
           FROM zone_tarifaire z
           LEFT JOIN reservation_zone rz ON rz.zone_tarifaire_id = z.id
           LEFT JOIN v_reservation_statut v ON v.id = rz.reservation_id
          WHERE z.festival_id = ANY ($1::int[])
          GROUP BY z.id
          ORDER BY z.festival_id, z.id`,
        [festivalIds, [...STATUTS_SANS_TABLES]],
      );
      return res.rows;
    },
  };
}

export type FestivalDepot = ReturnType<typeof creerFestivalDepot>;
