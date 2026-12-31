import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { creerMigrationDepot } from '../depots/migration.depot.js';
import type { Transactionneur } from './transaction.js';

/**
 * Dossier des migrations, relatif au dossier de lancement de l'API :
 * db/migrations dans le dépôt (lancement depuis back/), /db/migrations dans les conteneurs (lancement depuis /app).
 */
export const DOSSIER_MIGRATIONS = join('..', 'db', 'migrations');

/** NNN_description.sql (CONTRIBUTING.md). */
const NOM_MIGRATION = /^(\d{3})_[a-z0-9_]+\.sql$/;

/** Fichiers de migration du dossier, dans l'ordre de leur numéro. */
async function listerFichiers(dossier: string): Promise<string[]> {
  const fichiers = (await readdir(dossier)).filter((f) => f.endsWith('.sql')).sort();
  if (fichiers.length === 0) throw new Error(`Aucune migration dans le dossier ${dossier}`);

  const numeros = new Set<string>();
  for (const fichier of fichiers) {
    const numero = NOM_MIGRATION.exec(fichier)?.[1];
    if (!numero) throw new Error(`Nom de migration invalide : ${fichier} (NNN_description.sql)`);
    if (numeros.has(numero)) throw new Error(`Deux migrations portent le numéro ${numero}`);
    numeros.add(numero);
  }
  return fichiers;
}

/**
 * Applique les migrations manquantes, dans l'ordre (DAT section 5, ADR-010), et renvoie leurs noms.
 * Chaque migration est notée dans schema_migrations dans la même transaction : si elle échoue,
 * rien n'en reste, les suivantes ne sont pas tentées et l'API ne démarre pas.
 */
export async function appliquerMigrations(
  transaction: Transactionneur,
  dossier: string = DOSSIER_MIGRATIONS,
): Promise<string[]> {
  const fichiers = await listerFichiers(dossier);

  await transaction(async (client) => {
    const depot = creerMigrationDepot(client);
    await depot.verrouiller();
    if (await depot.suiviExiste()) return;
    // Base créée par l'ancien db/init.sh : on ne sait pas quelles migrations elle a reçues.
    if (await depot.schemaExiste()) {
      throw new Error(
        'La base contient déjà des tables mais pas schema_migrations : elle date d’avant le lanceur ' +
          'de migrations. En développement, la recréer (efface ses données) : docker compose down -v',
      );
    }
    await depot.creerSuivi();
  });

  const appliquees: string[] = [];
  for (const fichier of fichiers) {
    const sql = await readFile(join(dossier, fichier), 'utf8');
    try {
      const nouvelle = await transaction(async (client) => {
        const depot = creerMigrationDepot(client);
        await depot.verrouiller();
        if (await depot.estAppliquee(fichier)) return false;
        await depot.executer(sql);
        await depot.noter(fichier);
        return true;
      });
      if (nouvelle) appliquees.push(fichier);
    } catch (erreur) {
      throw new Error(`Échec de la migration ${fichier}`, { cause: erreur });
    }
  }
  return appliquees;
}
