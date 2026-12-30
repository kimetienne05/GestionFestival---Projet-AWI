/**
 * PATCH /api/v1/auth/moi/mot-de-passe : chaque compte change son propre mot de passe.
 * Sur un vrai PostgreSQL en mémoire (PGlite), avec la migration initiale.
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';

const ANCIEN = 'ancien-mot-de-passe';
const NOUVEAU = 'nouveau-mot-de-passe';

const base = new PGlite();
const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: 'x'.repeat(32),
  cookieSecurise: false,
});

// Une adresse IP par test : la limite de 10 essais par minute ne déborde pas d'un test sur l'autre.
let ip = '';
let numero = 0;
let cookie = '';

const connecter = (login: string, motDePasse: string) =>
  request(app)
    .post('/api/v1/auth/connexion')
    .set('X-Forwarded-For', ip)
    .send({ login, motDePasse });

const changer = (corps: object, jeton = cookie) =>
  request(app)
    .patch('/api/v1/auth/moi/mot-de-passe')
    .set('X-Forwarded-For', ip)
    .set('Cookie', jeton)
    .send(corps);

beforeAll(async () => {
  const migration = new URL('../../db/migrations/001_initial.sql', import.meta.url);
  await base.exec(readFileSync(migration, 'utf8'));
});

afterAll(async () => {
  await base.close();
});

beforeEach(async () => {
  ip = `198.51.100.${++numero}`;
  await base.query('DELETE FROM utilisateur');
  await base.query(
    `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('marie', $1, 1), ('paul', $1, 5)`,
    [bcrypt.hashSync(ANCIEN, 4)],
  );
  const rep = await connecter('marie', ANCIEN);
  cookie = String(rep.headers['set-cookie']).split(';')[0]!;
});

describe('PATCH /api/v1/auth/moi/mot-de-passe', () => {
  it('change le mot de passe d’un membre, et seulement le sien', async () => {
    const rep = await changer({ motDePasseActuel: ANCIEN, nouveauMotDePasse: NOUVEAU });
    expect(rep.status).toBe(204);
    expect((await connecter('marie', ANCIEN)).status).toBe(401);
    expect((await connecter('marie', NOUVEAU)).status).toBe(200);
    expect((await connecter('paul', ANCIEN)).status).toBe(200);

    const { rows } = await base.query<{ hache: string }>(
      `SELECT mot_de_passe_hash AS hache FROM utilisateur WHERE login = 'marie'`,
    );
    expect(rows[0]!.hache).toMatch(/^\$2[aby]\$12\$/); // haché bcrypt, coût 12, jamais en clair
  });

  it('refuse un mot de passe actuel faux (401), sans rien changer', async () => {
    const rep = await changer({ motDePasseActuel: 'faux', nouveauMotDePasse: NOUVEAU });
    expect(rep.status).toBe(401);
    expect(rep.body.code).toBe('IDENTIFIANTS_INVALIDES');
    expect((await connecter('marie', ANCIEN)).status).toBe(200);
  });

  it.each([
    ['sans mot de passe actuel', { nouveauMotDePasse: NOUVEAU }],
    ['sans nouveau mot de passe', { motDePasseActuel: ANCIEN }],
    ['nouveau vide', { motDePasseActuel: ANCIEN, nouveauMotDePasse: '' }],
    [
      'nouveau de moins de 12 caractères',
      { motDePasseActuel: ANCIEN, nouveauMotDePasse: 'a'.repeat(11) },
    ],
    [
      'nouveau de plus de 72 octets',
      { motDePasseActuel: ANCIEN, nouveauMotDePasse: 'é'.repeat(37) },
    ],
  ])('refuse des données invalides (400) : %s', async (_cas, corps) => {
    const rep = await changer(corps);
    expect(rep.status).toBe(400);
    expect(rep.body.code).toBe('DONNEES_INVALIDES');
  });

  it('accepte un nouveau mot de passe de 12 caractères', async () => {
    const rep = await changer({ motDePasseActuel: ANCIEN, nouveauMotDePasse: 'a'.repeat(12) });
    expect(rep.status).toBe(204);
  });

  it('refuse un visiteur et un compte désactivé depuis sa connexion (401)', async () => {
    const corps = { motDePasseActuel: ANCIEN, nouveauMotDePasse: NOUVEAU };
    expect((await changer(corps, '')).status).toBe(401);
    await base.query(`UPDATE utilisateur SET actif = FALSE WHERE login = 'marie'`);
    const rep = await changer(corps);
    expect(rep.status).toBe(401);
    expect(rep.body.code).toBe('NON_AUTHENTIFIE');
  });

  it('limite les essais, comme la connexion (429)', async () => {
    const essai = { motDePasseActuel: 'faux', nouveauMotDePasse: NOUVEAU };
    // La connexion de beforeEach compte pour un essai : il en reste 9.
    for (let i = 0; i < 9; i++) expect((await changer(essai)).status).toBe(401);
    expect((await changer(essai)).status).toBe(429);
  });
});
