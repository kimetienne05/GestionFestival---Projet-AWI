import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

import pg from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';

import { expect, it } from 'vitest';

import { creerApp } from '../src/app.js';

const SECRET = 'secret-de-test-suffisamment-long-pour-hs256';

const urlBase =
  process.env.TEST_DATABASE_URL ?? (process.env.CI ? process.env.DATABASE_URL : undefined);

function cookiePour(id: number, login: string): string {
  const jeton = jwt.sign(
    {
      id,
      login,
      niveau: 5,
      estTresorier: false,
      authentifie_le: Math.floor(Date.now() / 1000),
    },
    SECRET,
    {
      algorithm: 'HS256',
      expiresIn: '2h',
    },
  );

  return `jeton=${jeton}`;
}

it.skipIf(!urlBase)(
  'conserve un administrateur actif lors de deux désactivations concurrentes',
  async () => {
    // Schéma isolé pour ne pas modifier
    // les données des autres tests.

    const schema = `test_utilisateurs_${randomBytes(8).toString('hex')}`;

    const administration = new pg.Pool({
      connectionString: urlBase,
    });

    const pool = new pg.Pool({
      connectionString: urlBase,
      options: `-c search_path=${schema}`,
    });

    try {
      await administration.query(`CREATE SCHEMA "${schema}"`);

      const migration = readFileSync(
        new URL('../../db/migrations/001_initial.sql', import.meta.url),
        'utf8',
      );

      await pool.query(migration);

      const hache = bcrypt.hashSync('mot-de-passe-test', 4);

      await pool.query(
        `INSERT INTO utilisateur (
          login,
          mot_de_passe_hash,
          niveau
        )
        VALUES
          ('admin1', $1, 5),
          ('admin2', $1, 5)`,
        [hache],
      );

      const app = creerApp({
        db: pool,
        secretJwt: SECRET,
        cookieSecurise: false,
      });

      const resultats = await Promise.all([
        request(app)
          .patch('/api/v1/utilisateurs/1/desactivation')
          .set('Cookie', cookiePour(1, 'admin1')),

        request(app)
          .patch('/api/v1/utilisateurs/2/desactivation')
          .set('Cookie', cookiePour(2, 'admin2')),
      ]);

      const statuts = resultats.map((rep) => rep.status).sort((a, b) => a - b);

      expect(statuts).toEqual([200, 409]);

      const conflit = resultats.find((rep) => rep.status === 409);

      expect(conflit?.body.code).toBe('DERNIER_ADMINISTRATEUR');

      const admins = await pool.query<{
        nombre: number;
      }>(`
        SELECT COUNT(*)::int AS nombre
        FROM utilisateur
        WHERE niveau = 5
        AND actif = TRUE
      `);

      expect(admins.rows[0]!.nombre).toBe(1);
    } finally {
      await pool.end();

      try {
        await administration.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await administration.end();
      }
    }
  },
);
