/**
 * Lanceur de migrations (#67) : ordre, suivi dans schema_migrations, transaction par migration.
 * Sur un vrai PostgreSQL en mémoire (PGlite).
 */
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appliquerMigrations } from '../src/db/migrations.js';
import type { Executeur } from '../src/db/pool.js';
import type { Transactionneur } from '../src/db/transaction.js';

let base: PGlite;
let dossier: string;

// Comme le pilote pg : sans paramètre, une requête peut contenir plusieurs instructions.
const transaction: Transactionneur = (travail) =>
  base.transaction((tx) =>
    travail({
      query: async (sql: string, valeurs?: unknown[]) =>
        valeurs ? tx.query(sql, valeurs) : (await tx.exec(sql)).at(-1),
    } as unknown as Executeur),
  );

const ecrire = (nom: string, sql: string) => writeFile(join(dossier, nom), sql);

async function suivi(): Promise<string[]> {
  const res = await base.query<{ nom: string }>('SELECT nom FROM schema_migrations ORDER BY nom');
  return res.rows.map((l) => l.nom);
}

beforeEach(async () => {
  base = new PGlite();
  dossier = await mkdtemp(join(tmpdir(), 'migrations-'));
});

afterEach(async () => {
  await base.close();
  await rm(dossier, { recursive: true });
});

describe('appliquerMigrations', () => {
  it('applique les migrations du dépôt sur une base vide, puis plus rien au démarrage suivant', async () => {
    const duDepot = fileURLToPath(new URL('../../db/migrations/', import.meta.url));
    const attendues = (await readdir(duDepot)).filter((f) => f.endsWith('.sql')).sort();

    expect(await appliquerMigrations(transaction, duDepot)).toEqual(attendues);
    expect(await suivi()).toEqual(attendues);
    expect(await appliquerMigrations(transaction, duDepot)).toEqual([]);
  });

  it('n’applique que les migrations manquantes, dans l’ordre', async () => {
    await ecrire('002_b.sql', 'ALTER TABLE t ADD COLUMN b INT;');
    await ecrire('001_a.sql', 'CREATE TABLE t (a INT); INSERT INTO t VALUES (1);');
    expect(await appliquerMigrations(transaction, dossier)).toEqual(['001_a.sql', '002_b.sql']);

    await ecrire('003_c.sql', 'UPDATE t SET b = 3;');
    expect(await appliquerMigrations(transaction, dossier)).toEqual(['003_c.sql']);
    expect((await base.query('SELECT a, b FROM t')).rows).toEqual([{ a: 1, b: 3 }]);
  });

  it('annule entièrement une migration qui échoue et s’arrête là', async () => {
    await ecrire('001_a.sql', 'CREATE TABLE t (a INT);');
    await ecrire('002_b.sql', 'CREATE TABLE u (a INT); INSERT INTO inconnue VALUES (1);');
    await ecrire('003_c.sql', 'CREATE TABLE v (a INT);');

    await expect(appliquerMigrations(transaction, dossier)).rejects.toThrow('002_b.sql');
    expect(await suivi()).toEqual(['001_a.sql']);
    const tables = await base.query(`SELECT to_regclass('u') AS u, to_regclass('v') AS v`);
    expect(tables.rows).toEqual([{ u: null, v: null }]);

    // Une fois corrigée, elle passe au démarrage suivant.
    await ecrire('002_b.sql', 'CREATE TABLE u (a INT);');
    expect(await appliquerMigrations(transaction, dossier)).toEqual(['002_b.sql', '003_c.sql']);
  });

  it('refuse une base créée avant le lanceur, sans y toucher', async () => {
    await base.exec('CREATE TABLE festival (id INT);');
    await ecrire('001_a.sql', 'CREATE TABLE t (a INT);');
    await expect(appliquerMigrations(transaction, dossier)).rejects.toThrow('schema_migrations');
    const res = await base.query(`SELECT to_regclass('schema_migrations') AS s`);
    expect(res.rows).toEqual([{ s: null }]);
  });

  it('refuse un dossier vide, un nom invalide et deux migrations du même numéro', async () => {
    await expect(appliquerMigrations(transaction, dossier)).rejects.toThrow('Aucune migration');
    await ecrire('001_a.sql', 'SELECT 1;');
    await ecrire('001_b.sql', 'SELECT 1;');
    await expect(appliquerMigrations(transaction, dossier)).rejects.toThrow('numéro 001');
    await rm(join(dossier, '001_b.sql'));
    await ecrire('ajout.sql', 'SELECT 1;');
    await expect(appliquerMigrations(transaction, dossier)).rejects.toThrow('ajout.sql');
  });
});
