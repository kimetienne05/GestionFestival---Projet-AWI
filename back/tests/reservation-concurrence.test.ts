/**
 * Surréservation impossible quand plusieurs commerciaux enregistrent en même temps (ADR-008).
 * Il faut un vrai serveur PostgreSQL : PGlite n'a qu'une connexion, rien ne s'y passe en parallèle.
 * Dans la CI, c'est le service « db » ; en local, donner TEST_DATABASE_URL, sinon le test est ignoré.
 */
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerPool } from '../src/db/pool.js';
import { avecTransaction } from '../src/db/transaction.js';
import { creerReservationDepot } from '../src/depots/reservation.depot.js';
import { ErreurConflit } from '../src/erreurs.js';
import { creerReservationService } from '../src/services/reservation.service.js';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const NB_COMMERCIAUX = 10;

const urlBase =
  process.env['TEST_DATABASE_URL'] ?? (process.env['CI'] ? process.env['DATABASE_URL'] : undefined);

describe.skipIf(!urlBase)('réservations simultanées', () => {
  // Schéma à part, supprimé à la fin : les données de la base ne sont pas touchées.
  const schema = `test_reservation_${randomBytes(8).toString('hex')}`;
  let administration: pg.Pool;
  let pool: pg.Pool;

  beforeAll(async () => {
    administration = creerPool(urlBase!);
    await administration.query(`CREATE SCHEMA ${schema}`);
    pool = new pg.Pool({
      connectionString: urlBase,
      max: NB_COMMERCIAUX,
      options: `-c search_path=${schema}`,
    });
    for (const f of readdirSync(MIGRATIONS).sort()) {
      await pool.query(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
    }
  });

  beforeEach(async () => {
    await pool.query(`
      TRUNCATE festival, structure, utilisateur RESTART IDENTITY CASCADE;
      INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('claire', 'x', 4);
      INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2)
      VALUES ('A', 'Ici', CURRENT_DATE + 30, CURRENT_DATE + 31, 48, 4);
      INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table)
      VALUES (1, 'Hall', 6, 100), (1, 'Mezzanine', 20, 100);
      INSERT INTO structure (nom, est_exposant)
      SELECT 'Exposant ' || n, TRUE FROM generate_series(1, ${NB_COMMERCIAUX}) n;
      INSERT INTO reservation (festival_id, exposant_id, createur_id) SELECT 1, id, 1 FROM structure;
    `);
  });

  afterAll(async () => {
    await pool?.end();
    await administration?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await administration?.end();
  });

  /** Une demande par commercial, toutes lancées en même temps. */
  async function reserverEnsemble(demandes: (n: number) => { zoneId: number; nbTables: number }[]) {
    const service = creerReservationService(creerReservationDepot(pool), (travail) =>
      avecTransaction(pool, travail),
    );
    const resultats = await Promise.allSettled(
      Array.from({ length: NB_COMMERCIAUX }, (_, i) =>
        service.modifier(i + 1, {
          zones: demandes(i),
          reserveeLe: null,
          exposantSeDeplace: false,
          tablesOffertes: 0,
          remiseMontant: '0',
          animationParAssociation: false,
          notes: null,
          listeJeuxDemandeeLe: null,
          listeJeuxObtenueLe: null,
          jeuxRecusLe: null,
        }),
      ),
    );
    const prises = await pool.query<{ total: number }>(
      'SELECT COALESCE(SUM(nb_tables), 0)::int AS total FROM reservation_zone',
    );
    return {
      acceptees: resultats.filter((r) => r.status === 'fulfilled').length,
      refus: resultats.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : [])),
      tables: prises.rows[0]!.total,
    };
  }

  const refusPropres = (refus: unknown[]) =>
    refus.every((e) => e instanceof ErreurConflit && e.code === 'CAPACITE_DEPASSEE');

  it('ne dépasse jamais la capacité de la zone (6 tables, 10 demandes de 2)', async () => {
    const r = await reserverEnsemble(() => [{ zoneId: 1, nbTables: 2 }]);
    expect(r).toMatchObject({ acceptees: 3, tables: 6 });
    expect(refusPropres(r.refus)).toBe(true);
  });

  it('ne dépasse jamais l’espace du festival (12 tables), sans interblocage entre zones', async () => {
    // Une demande sur deux cite les zones dans l'ordre inverse.
    const r = await reserverEnsemble((n) => {
      const demandes = [
        { zoneId: 1, nbTables: 1 },
        { zoneId: 2, nbTables: 2 },
      ];
      return n % 2 === 0 ? demandes : demandes.reverse();
    });
    expect(r).toMatchObject({ acceptees: 4, tables: 12 });
    expect(refusPropres(r.refus)).toBe(true);
  });

  it('n’ouvre qu’un dossier quand deux commerciaux créent le même en même temps', async () => {
    await pool.query('DELETE FROM reservation');
    const service = creerReservationService(creerReservationDepot(pool), (travail) =>
      avecTransaction(pool, travail),
    );
    const resultats = await Promise.allSettled(
      Array.from({ length: NB_COMMERCIAUX }, () =>
        service.creer(
          {
            festivalId: 1,
            exposantId: 1,
            zones: [{ zoneId: 1, nbTables: 1 }],
            reserveeLe: null,
            exposantSeDeplace: false,
            tablesOffertes: 0,
            remiseMontant: '0',
            animationParAssociation: false,
            notes: null,
            listeJeuxDemandeeLe: null,
            listeJeuxObtenueLe: null,
            jeuxRecusLe: null,
          },
          1,
        ),
      ),
    );
    const refus = resultats.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    expect(refus).toHaveLength(NB_COMMERCIAUX - 1);
    expect(
      refus.every((e) => e instanceof ErreurConflit && e.code === 'RESERVATION_EXISTANTE'),
    ).toBe(true);
  });

  it('absents qui reviennent ensemble : pas plus de tables que la zone n’en a', async () => {
    await pool.query(`
      UPDATE reservation SET statut = 'sera_absent';
      INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables)
      SELECT id, 1, 1 FROM reservation;
    `);
    const service = creerReservationService(creerReservationDepot(pool), (travail) =>
      avecTransaction(pool, travail),
    );
    const resultats = await Promise.allSettled(
      Array.from({ length: NB_COMMERCIAUX }, (_, i) => service.changerStatut(i + 1, 'present')),
    );
    const refus = resultats.filter((r) => r.status === 'rejected');
    expect(refus).toHaveLength(NB_COMMERCIAUX - 6); // Hall : 6 tables
    for (const r of refus) expect(r.reason).toBeInstanceOf(ErreurConflit);
    const presents = await pool.query(
      "SELECT count(*)::int AS n FROM reservation WHERE statut = 'present'",
    );
    expect(presents.rows[0].n).toBe(6);
  });
});
