import type { Executeur } from '../db/pool.js';
import { ErreurConflit } from '../erreurs.js';
import type { NouvelleZonePlan, ZonePlan } from '../types/zone-plan.types.js';
import { STATUTS_SANS_TABLES } from './festival.depot.js';

const COLONNES = `id, nom, nb_tables AS "nbTables", zone_tarifaire_id AS "zoneTarifaireId"`;

/** Ce qui occupe une zone du plan, lu une fois la zone verrouillée. */
export interface UsageZonePlan {
  zone_tarifaire_id: number;
  nb_jeux: number; // jeux placés, quel que soit le statut de la réservation
  tables_occupees: number; // somme des parts de table des réservations actives
  nb_zones_festival: number;
}

/** UNIQUE (festival_id, nom) : deux zones du plan d'un même festival ne portent pas le même nom. */
function traduire(erreur: unknown, nom: string): unknown {
  return (erreur as { code?: string }).code === '23505'
    ? new ErreurConflit('NOM_DEJA_UTILISE', `Une zone du plan s'appelle déjà « ${nom} »`)
    : erreur;
}

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerZonePlanDepot(db: Executeur) {
  return {
    /** Zones du plan d'un festival, dans l'ordre de création. */
    async listerParFestival(festivalId: number): Promise<ZonePlan[]> {
      const res = await db.query<ZonePlan>(
        `SELECT ${COLONNES} FROM zone_plan WHERE festival_id = $1 ORDER BY id`,
        [festivalId],
      );
      return res.rows;
    },

    /** Vrai si la zone tarifaire existe et appartient à ce festival. */
    async zoneTarifaireDuFestival(festivalId: number, zoneTarifaireId: number): Promise<boolean> {
      const res = await db.query(
        'SELECT 1 FROM zone_tarifaire WHERE id = $1 AND festival_id = $2',
        [zoneTarifaireId, festivalId],
      );
      return (res.rowCount ?? 0) > 0;
    },

    async inserer(festivalId: number, z: NouvelleZonePlan): Promise<ZonePlan> {
      try {
        const res = await db.query<ZonePlan>(
          `INSERT INTO zone_plan (festival_id, zone_tarifaire_id, nom, nb_tables)
           VALUES ($1, $2, $3, $4)
           RETURNING ${COLONNES}`,
          [festivalId, z.zoneTarifaireId, z.nom, z.nbTables],
        );
        return res.rows[0]!;
      } catch (erreur) {
        throw traduire(erreur, z.nom);
      }
    },

    /**
     * Verrouille une zone du plan et dit ce qui l'occupe : aucun jeu ne peut y être placé avant
     * la fin de la transaction. null si elle n'existe pas ou appartient à un autre festival.
     */
    async verrouiller(festivalId: number, zoneId: number): Promise<UsageZonePlan | null> {
      const zone = await db.query(
        'SELECT 1 FROM zone_plan WHERE id = $1 AND festival_id = $2 FOR UPDATE',
        [zoneId, festivalId],
      );
      if ((zone.rowCount ?? 0) === 0) return null;
      const res = await db.query<UsageZonePlan>(
        `SELECT z.zone_tarifaire_id,
                count(rj.id)::int AS nb_jeux,
                COALESCE(SUM(rj.part_table) FILTER (WHERE v.statut_effectif <> ALL ($3::text[])), 0)::float8
                  AS tables_occupees,
                (SELECT count(*) FROM zone_plan WHERE festival_id = $2)::int AS nb_zones_festival
           FROM zone_plan z
           LEFT JOIN reservation_jeu rj ON rj.zone_plan_id = z.id
           LEFT JOIN v_reservation_statut v ON v.id = rj.reservation_id
          WHERE z.id = $1
          GROUP BY z.id`,
        [zoneId, festivalId, [...STATUTS_SANS_TABLES]],
      );
      return res.rows[0]!;
    },

    async modifier(zoneId: number, z: NouvelleZonePlan): Promise<ZonePlan> {
      try {
        const res = await db.query<ZonePlan>(
          `UPDATE zone_plan SET zone_tarifaire_id = $2, nom = $3, nb_tables = $4
            WHERE id = $1
        RETURNING ${COLONNES}`,
          [zoneId, z.zoneTarifaireId, z.nom, z.nbTables],
        );
        return res.rows[0]!;
      } catch (erreur) {
        throw traduire(erreur, z.nom);
      }
    },

    async supprimer(zoneId: number): Promise<void> {
      await db.query('DELETE FROM zone_plan WHERE id = $1', [zoneId]);
    },
  };
}

export type ZonePlanDepot = ReturnType<typeof creerZonePlanDepot>;
