/**
 * Création et lecture des factures (#50, BF10, BF11, ADR-003, ADR-007), sur un PostgreSQL en mémoire
 * (PGlite) avec les migrations et les données de démonstration.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';
import { formaterNumero, lignesAFacturer } from '../src/services/facture.service.js';

const DB = new URL('../../db/', import.meta.url);
const MOT_DE_PASSE = 'mot-de-passe-de-test';

const base = new PGlite();
const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: 'x'.repeat(32),
  cookieSecurise: false,
  transaction: (travail) => base.transaction((tx) => travail(tx as unknown as Executeur)),
});

const COMPTES = {
  membre: [1, false],
  plan: [3, false],
  commercial: [4, false],
  admin: [5, false],
  tresorier: [1, true],
  adminTresorier: [5, true],
} as const;
type Compte = keyof typeof COMPTES;
const cookies = {} as Record<Compte, string>;

let lune: number; // Éditions Lune Bleue, festival 2027 : 30 tables au Grand hall, 34 en Mezzanine

const url = (id: number | string) => `/api/v1/reservations/${id}/factures`;
const facturer = (id: number | string, compte: Compte = 'tresorier') =>
  request(app).post(url(id)).set('Cookie', cookies[compte]);
const lire = (id: number | string, compte: Compte = 'tresorier') =>
  request(app).get(url(id)).set('Cookie', cookies[compte]);

/** Réservation d'un exposant pour le Festival du Jeu 2027. */
async function reservationDe(exposant: string): Promise<number> {
  const res = await base.query<{ id: number }>(
    `SELECT r.id FROM reservation r
       JOIN structure s ON s.id = r.exposant_id
       JOIN festival f ON f.id = r.festival_id
      WHERE s.nom = $1 AND f.nom = 'Festival du Jeu 2027'`,
    [exposant],
  );
  return res.rows[0]!.id;
}

async function dernierNumero(): Promise<number> {
  const res = await base.query<{ n: number }>('SELECT dernier_numero AS n FROM compteur_piece');
  return res.rows[0]!.n;
}

beforeAll(async () => {
  const migrations = new URL('migrations/', DB);
  for (const f of readdirSync(migrations).sort()) {
    await base.exec(readFileSync(new URL(f, migrations), 'utf8'));
  }
  await base.exec(readFileSync(new URL('seed/festivals-demo.sql', DB), 'utf8'));
  await base.exec(`UPDATE structure SET adresse = '3 rue des Dés', pays = 'France'
                    WHERE nom = 'Éditions Lune Bleue'`);

  const hache = bcrypt.hashSync(MOT_DE_PASSE, 4); // coût 4 : tests rapides
  for (const [login, [niveau, estTresorier]] of Object.entries(COMPTES)) {
    await base.query(
      'INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier) VALUES ($1, $2, $3, $4)',
      [login, hache, niveau, estTresorier],
    );
    const res = await request(app)
      .post('/api/v1/auth/connexion')
      .send({ login, motDePasse: MOT_DE_PASSE });
    cookies[login as Compte] = res.headers['set-cookie']![0]!.split(';')[0]!;
  }
  lune = await reservationDe('Éditions Lune Bleue');
});

// TRUNCATE ne passe pas par les déclencheurs d'immuabilité : réservé aux tests.
beforeEach(async () => {
  await base.exec(
    'TRUNCATE facture RESTART IDENTITY CASCADE; UPDATE compteur_piece SET dernier_numero = 0;',
  );
});

afterAll(async () => {
  await base.close();
});

describe('droits', () => {
  it('refuse un visiteur (401)', async () => {
    expect((await request(app).get(url(lune))).status).toBe(401);
    expect((await request(app).post(url(lune))).status).toBe(401);
  });

  it.each(['membre', 'plan'] as const)('refuse la lecture et la création : %s', async (compte) => {
    expect((await lire(lune, compte)).status).toBe(403);
    expect((await facturer(lune, compte)).status).toBe(403);
  });

  it.each(['commercial', 'admin'] as const)(
    'laisse lire mais refuse la création sans l’indicateur trésorier : %s',
    async (compte) => {
      expect((await lire(lune, compte)).status).toBe(200);
      expect((await facturer(lune, compte)).status).toBe(403);
      expect(await dernierNumero()).toBe(0);
    },
  );

  it('laisse créer un administrateur qui est aussi trésorier', async () => {
    expect((await facturer(lune, 'adminTresorier')).status).toBe(201);
  });
});

describe('POST /reservations/:id/factures', () => {
  it('fige les coordonnées, les lignes et le total de la réservation', async () => {
    const res = await facturer(lune);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: 1,
      type: 'facture',
      numero: 'F-000001',
      reservationId: lune,
      avoirDeId: null,
      remplaceId: null,
      exposant: { nom: 'Éditions Lune Bleue', adresse: '3 rue des Dés, Lyon, France' },
      lignes: [
        {
          libelle: 'Grand hall - 30 tables',
          quantite: '30.00',
          prixUnitaire: '120.00',
          montant: '3600.00',
        },
        {
          libelle: 'Mezzanine - 34 tables',
          quantite: '34.00',
          prixUnitaire: '150.00',
          montant: '5100.00',
        },
      ],
      montantTotal: '8700.00',
      statut: 'emise',
      emiseLe: expect.any(String),
      annuleeLe: null,
      rembourseeLe: null,
    });
  });

  it('ne change plus quand la réservation, les prix ou l’exposant changent ensuite', async () => {
    const { body: facture } = await facturer(lune);
    await base.exec(`
      BEGIN;
      UPDATE zone_tarifaire SET prix_table = 999;
      UPDATE reservation_zone SET nb_tables = 1 WHERE reservation_id = ${lune};
      UPDATE structure SET nom = 'Renommée', adresse = 'Ailleurs' WHERE nom = 'Éditions Lune Bleue';
    `);
    const apres = await lire(lune);
    await base.exec('ROLLBACK');
    expect(apres.body.elements).toEqual([facture]);
  });

  it('numérote à la suite, toutes réservations confondues', async () => {
    const autre = await reservationDe('Atelier Pions & Cie');
    expect((await facturer(lune)).body.numero).toBe('F-000001');
    expect((await facturer(autre)).body.numero).toBe('F-000002');
  });

  it('refuse (409) une deuxième facture tant que la première n’est pas annulée', async () => {
    await facturer(lune);
    const res = await facturer(lune);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'FACTURE_DEJA_EMISE',
      details: { numero: 'F-000001' },
    });
    expect(await dernierNumero()).toBe(1);
  });

  it.each([
    ['Association Festival de jeux', 'RESERVATION_NON_FACTURABLE'],
    ['Les Jeux du Phare', 'RESERVATION_INACTIVE'], // annulée
    ['Dé Rouge Distribution', 'RESERVATION_INACTIVE'], // sera absent
    ['Animajeux', 'RIEN_A_FACTURER'], // aucune table
  ])('refuse (409) sans prendre de numéro : %s (%s)', async (exposant, code) => {
    const id = await reservationDe(exposant);
    const res = await facturer(id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(code);
    expect((await lire(id)).body).toEqual({ elements: [], total: 0, resteAPayer: '0.00' });
    expect(await dernierNumero()).toBe(0);
  });

  it.each(['999999', 'abc', '0'])('répond 404 pour une réservation inconnue : %s', async (id) => {
    expect((await facturer(id)).status).toBe(404);
    expect((await lire(id)).status).toBe(404);
  });
});

describe('lignesAFacturer', () => {
  const ligne = { zoneId: 1, nom: 'Hall', nbTables: 1, prixUnitaire: '10.10', montant: '10.10' };
  const prix = { lignes: [ligne], tables: '10.10', repas: '0.00', remise: '0.00', total: '10.10' };

  it('écrit « table » au singulier', () => {
    expect(lignesAFacturer(prix)[0]!.libelle).toBe('Hall - 1 table');
  });

  it('refuse d’émettre une facture dont les lignes ne font pas le total', () => {
    expect(() => lignesAFacturer({ ...prix, repas: '5.00', total: '15.10' })).toThrow(
      'Lignes de facture incomplètes',
    );
  });
});

it('formate les numéros, y compris au-delà de six chiffres', () => {
  expect(formaterNumero('facture', 41)).toBe('F-000041');
  expect(formaterNumero('avoir', 42)).toBe('A-000042');
  expect(formaterNumero('facture', 1234567)).toBe('F-1234567');
});
