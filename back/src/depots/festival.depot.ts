import type { Executeur } from '../db/pool.js';
import { ErreurConflit } from '../erreurs.js';
import type { NouvelleZone } from '../types/festival.types.js';

/** Ligne de la table festival, telle que lue par le dépôt (dates déjà en texte ISO). */

export interface LigneFestival {
  id: number;
  nom: string;
  lieu: string;
  date_debut: string;
  date_fin: string;
  cree_le: string;
  est_archive: boolean;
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

/** Paramètres d'un festival, recopiés lors d'une copie (règle « Copie d'un festival »). */

export interface ParametresFestival {
  surface_totale_m2: number;
  taille_table_m2: string;
  prix_repas: string | null; // null : pas de repas
}

/** Ligne d'une zone tarifaire détaillée, avec son occupation. */

export interface LigneZoneDetaillee extends LigneZoneOccupee {
  prix_table: string;
  prix_m2: string;
  remise_precommande_pct: number;
  date_limite_remise: string | null;
  nb_reservations: number;
}

/** Zone tarifaire à insérer : le prix au m² est déjà calculé par le service. */

export type ZoneAInserer = NouvelleZone & { prixM2: string };

/** Festival à insérer, déjà validé par le service. */

export interface FestivalAInserer {
  nom: string;
  lieu: string;
  dateDebut: string;
  dateFin: string;
  surfaceTotaleM2: number;
  tailleTableM2: number;
  prixRepas: string | null;
}

/** Ligne d'un festival avec ses paramètres (détail, modification). */

export interface LigneFestivalDetaille extends LigneFestival {
  surface_totale_m2: number;
  taille_table_m2: number;
  prix_repas: string | null;
}

/** Code PostgreSQL d'une violation d'unicité. */

const VIOLATION_UNICITE = '23505';

/** Colonnes d'un festival détaillé ; dates converties en texte dans la requête (pas de décalage de fuseau). */

const COLONNES_DETAIL = `id, nom, lieu,
       to_char(date_debut, 'YYYY-MM-DD') AS date_debut,
       to_char(date_fin, 'YYYY-MM-DD') AS date_fin,
       to_char(cree_le AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS cree_le,
       est_archive, surface_totale_m2, taille_table_m2::float8 AS taille_table_m2, prix_repas::text AS prix_repas`;

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerFestivalDepot(db: Executeur) {
  return {
    /** Nombre de festivals ; sans les archivés pour le visiteur. */
    async compter(avecArchives: boolean): Promise<number> {
      const res = await db.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM festival WHERE $1::boolean OR NOT est_archive',
        [avecArchives],
      );
      return res.rows[0]?.total ?? 0;
    },

    /** Festivals du plus récent au plus ancien (par date de création : festival courant par défaut, UC1). */
    async lister(
      limite: number,
      decalage: number,
      avecArchives: boolean,
    ): Promise<LigneFestival[]> {
      // Dates converties en texte dans la requête : pas de décalage de fuseau horaire en JavaScript.
      const res = await db.query<LigneFestival>(
        `SELECT id, nom, lieu,
                to_char(date_debut, 'YYYY-MM-DD') AS date_debut,
                to_char(date_fin, 'YYYY-MM-DD') AS date_fin,
                to_char(cree_le AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS cree_le,
                est_archive
           FROM festival
          WHERE $3::boolean OR NOT est_archive
          ORDER BY cree_le DESC, id DESC
          LIMIT $1 OFFSET $2`,
        [limite, decalage, avecArchives],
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

    /** Paramètres d'un festival existant, ou null s'il n'existe pas (source d'une copie). */
    async trouverParametres(id: number): Promise<ParametresFestival | null> {
      const res = await db.query<ParametresFestival>(
        `SELECT surface_totale_m2, taille_table_m2::text, prix_repas::text FROM festival WHERE id = $1`,
        [id],
      );
      return res.rows[0] ?? null;
    },

    /** Zones tarifaires d'un festival, dans l'ordre de création (source d'une copie). */
    async listerZones(festivalId: number): Promise<NouvelleZone[]> {
      const res = await db.query<NouvelleZone>(
        `SELECT nom, capacite, prix_table::text AS "prixTable",
                prix_m2::text AS "prixM2",
                remise_precommande_pct::float8 AS "remisePrecommandePct", NULL AS "dateLimiteRemise"
           FROM zone_tarifaire WHERE festival_id = $1 ORDER BY id`,
        [festivalId],
      );
      return res.rows;
    },

    /** Insère le festival ; un nom déjà pris devient un conflit 409 (contrainte UNIQUE). */
    async inserer(f: FestivalAInserer): Promise<LigneFestival> {
      try {
        const res = await db.query<LigneFestival>(
          `INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2, prix_repas)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, nom, lieu,
                     to_char(date_debut, 'YYYY-MM-DD') AS date_debut,
                     to_char(date_fin, 'YYYY-MM-DD') AS date_fin,
                     to_char(cree_le AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS cree_le,
                     est_archive`,
          [f.nom, f.lieu, f.dateDebut, f.dateFin, f.surfaceTotaleM2, f.tailleTableM2, f.prixRepas],
        );
        return res.rows[0]!;
      } catch (erreur) {
        if ((erreur as { code?: string }).code === VIOLATION_UNICITE) {
          throw new ErreurConflit('NOM_DEJA_UTILISE', `Un festival s'appelle déjà « ${f.nom} »`);
        }
        throw erreur;
      }
    },

    /** Insère une zone tarifaire du festival et renvoie son identifiant. */
    async insererZone(festivalId: number, z: ZoneAInserer): Promise<number> {
      try {
        const res = await db.query<{ id: number }>(
          `INSERT INTO zone_tarifaire
                     (festival_id, nom, capacite, prix_table, prix_m2, remise_precommande_pct, date_limite_remise)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            festivalId,
            z.nom,
            z.capacite,
            z.prixTable,
            z.prixM2,
            z.remisePrecommandePct,
            z.dateLimiteRemise,
          ],
        );
        return res.rows[0]!.id;
      } catch (erreur) {
        // UNIQUE (festival_id, nom) : deux zones d'un même festival ne portent pas le même nom.
        if ((erreur as { code?: string }).code === VIOLATION_UNICITE) {
          throw new ErreurConflit(
            'NOM_DEJA_UTILISE',
            `Une zone tarifaire s'appelle déjà « ${z.nom} »`,
          );
        }
        throw erreur;
      }
    },

    /**
     * Zones tarifaires détaillées d'un festival : prix, remise, tables restantes
     * et nombre de réservations qui ont des tables dans la zone (tous statuts confondus).
     */
    async listerZonesDetaillees(festivalId: number): Promise<LigneZoneDetaillee[]> {
      const res = await db.query<LigneZoneDetaillee>(
        `SELECT z.id, z.festival_id, z.nom, z.capacite,
                      z.prix_table::text AS prix_table, z.prix_m2::text AS prix_m2,
                      z.remise_precommande_pct::float8 AS remise_precommande_pct,
                      to_char(z.date_limite_remise, 'YYYY-MM-DD') AS date_limite_remise,
                      COALESCE(SUM(rz.nb_tables) FILTER (WHERE v.statut_effectif <> ALL ($2::text[])), 0)::int
                        AS tables_prises,
                      count(rz.reservation_id)::int AS nb_reservations
                 FROM zone_tarifaire z
                 LEFT JOIN reservation_zone rz ON rz.zone_tarifaire_id = z.id
                 LEFT JOIN v_reservation_statut v ON v.id = rz.reservation_id
                WHERE z.festival_id = $1
                GROUP BY z.id
                ORDER BY z.id`,
        [festivalId, [...STATUTS_SANS_TABLES]],
      );
      return res.rows;
    },

    /** Vrai si le festival existe ; verrouille sa ligne (ordre des verrous : festival, puis zones, ADR-008). */
    async verrouillerFestival(id: number): Promise<boolean> {
      const res = await db.query('SELECT 1 FROM festival WHERE id = $1 FOR UPDATE', [id]);
      return (res.rowCount ?? 0) > 0;
    },

    /** Festival et ses paramètres, ou null s'il n'existe pas. */
    async trouverParId(id: number): Promise<LigneFestivalDetaille | null> {
      const res = await db.query<LigneFestivalDetaille>(
        `SELECT ${COLONNES_DETAIL} FROM festival WHERE id = $1`,
        [id],
      );
      return res.rows[0] ?? null;
    },

    /**
     * Remplace les informations et paramètres d'un festival ; null s'il n'existe pas.
     * Un nom déjà pris par un autre festival devient un conflit 409 (contrainte UNIQUE).
     */
    async modifier(id: number, f: FestivalAInserer): Promise<LigneFestivalDetaille | null> {
      try {
        const res = await db.query<LigneFestivalDetaille>(
          `UPDATE festival
                      SET nom = $2, lieu = $3, date_debut = $4, date_fin = $5,
                          surface_totale_m2 = $6, taille_table_m2 = $7, prix_repas = $8
                    WHERE id = $1
                RETURNING ${COLONNES_DETAIL}`,
          [
            id,
            f.nom,
            f.lieu,
            f.dateDebut,
            f.dateFin,
            f.surfaceTotaleM2,
            f.tailleTableM2,
            f.prixRepas,
          ],
        );
        return res.rows[0] ?? null;
      } catch (erreur) {
        if ((erreur as { code?: string }).code === VIOLATION_UNICITE) {
          throw new ErreurConflit('NOM_DEJA_UTILISE', `Un festival s'appelle déjà « ${f.nom} »`);
        }
        throw erreur;
      }
    },

    /** Nombre de réservations du festival, tous statuts confondus. */
    async compterReservations(id: number): Promise<number> {
      const res = await db.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM reservation WHERE festival_id = $1',
        [id],
      );
      return res.rows[0]?.total ?? 0;
    },

    /** Supprime les zones du plan d'un festival (avant le festival lui-même, voir supprimer). */
    async supprimerZonesPlan(festivalId: number): Promise<void> {
      await db.query('DELETE FROM zone_plan WHERE festival_id = $1', [festivalId]);
    },

    /**
     * Supprime un festival ; ses zones tarifaires partent avec lui (CASCADE).
     * Ses zones du plan doivent déjà être supprimées : elles retiennent les zones tarifaires (RESTRICT).
     */
    async supprimer(id: number): Promise<void> {
      await db.query('DELETE FROM festival WHERE id = $1', [id]);
    },

    /** Archive ou désarchive un festival ; faux s'il n'existe pas. */
    async changerArchivage(id: number, estArchive: boolean): Promise<boolean> {
      const res = await db.query('UPDATE festival SET est_archive = $2 WHERE id = $1', [
        id,
        estArchive,
      ]);
      return (res.rowCount ?? 0) > 0;
    },

    /**
     * Verrouille une zone du festival et dit ce qui l'utilise.
     * null si la zone n'existe pas ou appartient à un autre festival.
     */
    async verrouillerZone(
      festivalId: number,
      zoneId: number,
    ): Promise<{
      nb_reservations: number;
      nb_zones_plan: number;
      nb_zones_festival: number;
    } | null> {
      const zone = await db.query(
        'SELECT 1 FROM zone_tarifaire WHERE id = $1 AND festival_id = $2 FOR UPDATE',
        [zoneId, festivalId],
      );
      if ((zone.rowCount ?? 0) === 0) return null;
      const res = await db.query<{
        nb_reservations: number;
        nb_zones_plan: number;
        nb_zones_festival: number;
      }>(
        `SELECT (SELECT count(*) FROM reservation_zone WHERE zone_tarifaire_id = $1)::int AS nb_reservations,
                      (SELECT count(*) FROM zone_plan WHERE zone_tarifaire_id = $1)::int AS nb_zones_plan,
                      (SELECT count(*) FROM zone_tarifaire WHERE festival_id = $2)::int AS nb_zones_festival`,
        [zoneId, festivalId],
      );
      return res.rows[0]!;
    },

    /** Remplace une zone tarifaire ; un nom déjà pris dans le festival devient un conflit 409. */
    async modifierZone(zoneId: number, z: ZoneAInserer): Promise<void> {
      try {
        await db.query(
          `UPDATE zone_tarifaire
                      SET nom = $2, capacite = $3, prix_table = $4, prix_m2 = $5,
                          remise_precommande_pct = $6, date_limite_remise = $7
                    WHERE id = $1`,
          [
            zoneId,
            z.nom,
            z.capacite,
            z.prixTable,
            z.prixM2,
            z.remisePrecommandePct,
            z.dateLimiteRemise,
          ],
        );
      } catch (erreur) {
        if ((erreur as { code?: string }).code === VIOLATION_UNICITE) {
          throw new ErreurConflit(
            'NOM_DEJA_UTILISE',
            `Une zone tarifaire s'appelle déjà « ${z.nom} »`,
          );
        }
        throw erreur;
      }
    },

    async supprimerZone(zoneId: number): Promise<void> {
      await db.query('DELETE FROM zone_tarifaire WHERE id = $1', [zoneId]);
    },

    /**
     * Copie : un dossier « pas contacté » pour chaque exposant du festival source (Q10).
     * Ne recopie ni les notes, ni les tables, ni les remises, ni les jeux, ni les factures.
     */
    async copierExposants(sourceId: number, cibleId: number, createurId: number): Promise<number> {
      const res = await db.query(
        `INSERT INTO reservation (festival_id, exposant_id, createur_id, statut, facturable)
         SELECT $2, exposant_id, $3, 'pas_contacte', facturable
           FROM reservation WHERE festival_id = $1`,
        [sourceId, cibleId, createurId],
      );
      return res.rowCount ?? 0;
    },
  };
}

export type FestivalDepot = ReturnType<typeof creerFestivalDepot>;
