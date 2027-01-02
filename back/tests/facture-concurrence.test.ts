/**
 * Numérotation sans trou ni doublon quand plusieurs pièces sont créées en même temps (#87, ADR-014).
 * Il faut un vrai serveur PostgreSQL : PGlite n'a qu'une connexion, rien ne s'y passe en parallèle.
 * Dans la CI, c'est le service « db » ; en local, donner TEST_DATABASE_URL, sinon le test est ignoré.
 */
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerPool } from '../src/db/pool.js';
import { avecTransaction } from '../src/db/transaction.js';
import { creerFactureDepot } from '../src/depots/facture.depot.js';
import { creerAnnulationReservationService } from '../src/services/annulation-reservation.service.js';
import { creerFactureService, type FactureService } from '../src/services/facture.service.js';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const NB = 10;

const urlBase =
  process.env['TEST_DATABASE_URL'] ?? (process.env['CI'] ? process.env['DATABASE_URL'] : undefined);

describe.skipIf(!urlBase)('pièces créées en même temps', () => {
  // Schéma à part, supprimé à la fin : les données de la base ne sont pas touchées.
  const schema = `test_facture_${randomBytes(8).toString('hex')}`;
  let administration: pg.Pool;
  let pool: pg.Pool;
  let service: FactureService;

  beforeAll(async () => {
    administration = creerPool(urlBase!);
    await administration.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({
      connectionString: urlBase,
      max: NB,
      options: `-c search_path=${schema}`,
    });
    for (const f of readdirSync(MIGRATIONS).sort()) {
      await pool.query(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
    }
    service = creerFactureService(creerFactureDepot(pool), (travail) =>
      avecTransaction(pool, travail),
    );
  });

  // Une réservation d'une table par exposant, dans deux festivals : les verrous des festivals ne
  // suffisent donc pas à mettre les créations à la file, c'est le compteur qui le fait.
  beforeEach(async () => {
    await pool.query(`
      TRUNCATE festival, structure, utilisateur RESTART IDENTITY CASCADE;
      UPDATE compteur_piece SET dernier_numero = 0;
      INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('t', 'x', 1);
      INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
      VALUES ('A', 'Ici', CURRENT_DATE + 30, CURRENT_DATE + 31, 400),
             ('B', 'Ici', CURRENT_DATE + 60, CURRENT_DATE + 61, 400);
      INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table)
      VALUES (1, 'Hall', 50, 100), (2, 'Hall', 50, 100);
      INSERT INTO structure (nom, est_exposant)
      SELECT 'Exposant ' || n, TRUE FROM generate_series(1, ${NB}) n;
      INSERT INTO reservation (festival_id, exposant_id, createur_id, statut)
      SELECT 1 + id % 2, id, 1, 'present' FROM structure ORDER BY id;
      INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables)
      SELECT id, festival_id, 1 FROM reservation;
    `);
  });

  afterAll(async () => {
    await pool?.end();
    await administration?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await administration?.end();
  });

  /** Partie numérique des numéros, dans l'ordre d'émission. */
  async function suite(): Promise<number[]> {
    const res = await pool.query<{ n: number }>(
      'SELECT substr(numero, 3)::int AS n FROM facture ORDER BY id',
    );
    return res.rows.map((l) => l.n);
  }

  const ids = Array.from({ length: NB }, (_, i) => i + 1);

  it('donne une suite sans trou ni doublon, même quand une création sur deux échoue', async () => {
    // Compte inexistant : la création échoue après avoir pris son numéro.
    const resultats = await Promise.allSettled(
      ids.map((id) => service.creer(id, id % 4 < 2 ? 1 : 999)),
    );
    const reussies = resultats.filter((r) => r.status === 'fulfilled').length;
    expect(reussies).toBeGreaterThan(0);
    expect(reussies).toBeLessThan(NB);
    expect(await suite()).toEqual(ids.slice(0, reussies));
  });

  it('mêle factures et avoirs dans la même suite', async () => {
    const factures = await Promise.all(ids.slice(0, 5).map((id) => service.creer(id, 1)));
    await Promise.all([
      ...factures.map((f) => service.annuler(f.id, 1)),
      ...ids.slice(5).map((id) => service.creer(id, 1)),
    ]);
    expect(await suite()).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it('ne crée qu’une facture et qu’un avoir pour des demandes simultanées identiques', async () => {
    const creations = await Promise.allSettled(ids.map(() => service.creer(1, 1)));
    expect(creations.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const annulations = await Promise.allSettled(ids.map(() => service.annuler(1, 1)));
    expect(annulations.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of [...creations, ...annulations]) {
      if (r.status === 'rejected') expect(r.reason).toMatchObject({ statut: 409 });
    }
    expect(await suite()).toEqual([1, 2]);
  });

  it('annule une réservation une seule fois, même en même temps que sa facture', async () => {
    await service.creer(1, 1);
    const reservations = creerAnnulationReservationService((travail) =>
      avecTransaction(pool, travail),
    );
    const resultats = await Promise.allSettled([
      ...ids.slice(1).map(() => reservations.annuler(1, 1)),
      service.annuler(1, 1),
    ]);
    const deReservation = resultats.slice(0, -1);
    expect(deReservation.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of resultats) {
      if (r.status === 'rejected') expect(r.reason).toMatchObject({ statut: 409 });
    }
    expect(await suite()).toEqual([1, 2]); // une facture, un seul avoir
  });
});
