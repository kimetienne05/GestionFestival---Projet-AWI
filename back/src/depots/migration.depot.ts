import type { Executeur } from '../db/pool.js';

/** Clé du verrou des migrations : un nombre arbitraire, propre à cet usage dans la base. */
const CLE_VERROU = 670_067;

/** Suivi des migrations SQL déjà appliquées (table schema_migrations, DAT section 5). */
export function creerMigrationDepot(db: Executeur) {
  return {
    /**
     * Réserve les migrations à cette transaction : si deux API démarrent en même temps,
     * la seconde attend la fin de la première. Le verrou est rendu au COMMIT ou au ROLLBACK.
     */
    async verrouiller(): Promise<void> {
      await db.query('SELECT pg_advisory_xact_lock($1)', [CLE_VERROU]);
    },

    /** Vrai si la table de suivi existe. */
    async suiviExiste(): Promise<boolean> {
      const res = await db.query<{ existe: boolean }>(
        `SELECT to_regclass('schema_migrations') IS NOT NULL AS existe`,
      );
      return res.rows[0]?.existe ?? false;
    },

    /** Vrai si le schéma initial est déjà là (table festival, créée par la migration 001). */
    async schemaExiste(): Promise<boolean> {
      const res = await db.query<{ existe: boolean }>(
        `SELECT to_regclass('festival') IS NOT NULL AS existe`,
      );
      return res.rows[0]?.existe ?? false;
    },

    async creerSuivi(): Promise<void> {
      await db.query(
        `CREATE TABLE schema_migrations (
           nom          VARCHAR(255) PRIMARY KEY,
           appliquee_le TIMESTAMPTZ NOT NULL DEFAULT now()
         )`,
      );
    },

    async estAppliquee(nom: string): Promise<boolean> {
      const res = await db.query('SELECT nom FROM schema_migrations WHERE nom = $1', [nom]);
      return res.rows.length > 0;
    },

    /** Exécute le contenu d'un fichier de migration (plusieurs instructions, sans paramètre). */
    async executer(sql: string): Promise<void> {
      await db.query(sql);
    },

    async noter(nom: string): Promise<void> {
      await db.query('INSERT INTO schema_migrations (nom) VALUES ($1)', [nom]);
    },
  };
}
