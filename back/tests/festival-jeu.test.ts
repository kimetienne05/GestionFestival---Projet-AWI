/**
 * Jeux d'un festival (BF20, annexe G) : GET /api/v1/festivals/:id/jeux.
 * Sur un vrai PostgreSQL en mémoire (PGlite), avec les migrations.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const MOT_DE_PASSE = 'mot-de-passe-de-test';

const base = new PGlite();
const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: 'x'.repeat(32),
  cookieSecurise: false,
});

let membre = '';
let url = '';

async function inserer(sql: string, parametres: unknown[] = []): Promise<number> {
  const res = await base.query<{ id: number }>(`${sql} RETURNING id`, parametres);
  return res.rows[0]!.id;
}

const lister = (requete = '') => request(app).get(`${url}${requete}`).set('Cookie', membre);
const noms = async (requete = '') =>
  (await lister(requete)).body.elements.map((j: { nom: string }) => j.nom);

beforeAll(async () => {
  for (const fichier of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await base.exec(readFileSync(new URL(fichier, MIGRATIONS), 'utf8'));
  }
  const utilisateur = await inserer(
    `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('marc', $1, 1)`,
    [bcrypt.hashSync(MOT_DE_PASSE, 4)], // coût 4 : tests rapides
  );
  const connexion = await request(app)
    .post('/api/v1/auth/connexion')
    .send({ login: 'marc', motDePasse: MOT_DE_PASSE });
  membre = connexion.headers['set-cookie']![0]!.split(';')[0]!;

  const festival = await inserer(
    `INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
     VALUES ('Festival test', 'Montpellier', CURRENT_DATE + 30, CURRENT_DATE + 31, 500)`,
  );
  url = `/api/v1/festivals/${festival}/jeux`;
  const tarifaire = await inserer(
    `INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table) VALUES ($1, 'Standard', 50, 100)`,
    [festival],
  );
  const hall = await inserer(
    `INSERT INTO zone_plan (festival_id, zone_tarifaire_id, nom, nb_tables) VALUES ($1, $2, 'Hall A', 20)`,
    [festival, tarifaire],
  );
  const editeurA = await inserer(
    `INSERT INTO structure (nom, est_editeur) VALUES ('Asmodee', true)`,
  );
  const editeurB = await inserer(`INSERT INTO structure (nom, est_editeur) VALUES ('Blue', true)`);

  /** Réservation d'un exposant, avec un jeu. */
  async function presenter(
    exposant: number,
    nom: string,
    auteurs: string | null,
    editeur: number,
    zone: number | null,
    validee: boolean,
  ): Promise<void> {
    const reservation = await inserer(
      `INSERT INTO reservation (festival_id, exposant_id, createur_id, statut, validee_le)
       VALUES ($1, $2, $3, 'present', CASE WHEN $4::boolean THEN now() END)`,
      [festival, exposant, utilisateur, validee],
    );
    const jeu = await inserer(`INSERT INTO jeu (nom, auteurs, editeur_id) VALUES ($1, $2, $3)`, [
      nom,
      auteurs,
      editeur,
    ]);
    await base.query(
      'INSERT INTO reservation_jeu (reservation_id, jeu_id, zone_plan_id) VALUES ($1, $2, $3)',
      [reservation, jeu, zone],
    );
  }

  await presenter(editeurA, 'Azul', 'Michael Kiesling', editeurB, hall, true);
  await presenter(editeurB, 'Dixit', null, editeurA, null, true);
  const autre = await inserer(`INSERT INTO structure (nom, est_exposant) VALUES ('Autre', true)`);
  await presenter(autre, 'Caché', null, editeurA, hall, false);
});

afterAll(async () => {
  await base.close();
});

describe('GET /festivals/:id/jeux', () => {
  it('donne à un membre les jeux des réservations validées, avec leur zone du plan', async () => {
    const res = await lister();
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.elements[0]).toMatchObject({
      nom: 'Azul',
      editeur: { nom: 'Blue' },
      zonePlan: { nom: 'Hall A' },
    });
    expect(res.body.elements[1]).toMatchObject({ nom: 'Dixit', zonePlan: null });
  });

  it('trie par éditeur, dans les deux sens', async () => {
    expect(await noms('?tri=editeur')).toEqual(['Dixit', 'Azul']);
    expect(await noms('?tri=editeur&ordre=desc')).toEqual(['Azul', 'Dixit']);
  });

  it('garde les auteurs et les zones absents à la fin', async () => {
    expect(await noms('?tri=auteur&ordre=desc')).toEqual(['Azul', 'Dixit']);
    expect(await noms('?tri=zone&ordre=desc')).toEqual(['Azul', 'Dixit']);
  });

  it('pagine', async () => {
    expect(await noms('?taille=1&page=2')).toEqual(['Dixit']);
  });

  it('refuse un tri inconnu, un visiteur et un festival inconnu', async () => {
    expect((await lister('?tri=prix')).status).toBe(400);
    expect((await request(app).get(url)).status).toBe(401);
    const inconnu = await request(app).get('/api/v1/festivals/999999/jeux').set('Cookie', membre);
    expect(inconnu.status).toBe(404);
  });
});