/**
 * /api/v1/structures/:id/contacts (BF5, UC4) : droits, validation, contacts d'une autre structure, cascade.
 * Sur un vrai PostgreSQL en mémoire (PGlite), avec les migrations et les données de démonstration.
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const MOT_DE_PASSE = 'mot-de-passe-de-test';

const base = new PGlite();
const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: 'x'.repeat(32),
  cookieSecurise: false,
});

const cookies: Record<string, string> = {};
let structureA = 0;
let structureB = 0;

const COMPLET = {
  nom: 'Martin',
  prenom: 'Paul',
  telMobile: '06 12 34 56 78',
  telFixe: '04 67 00 00 00',
  fonction: 'Responsable des salons',
  email: 'paul.martin@editeur.example',
};

const url = (structureId: number | string, contactId?: number | string) =>
  `/api/v1/structures/${structureId}/contacts${contactId === undefined ? '' : `/${contactId}`}`;

async function structureNeuve(nom: string): Promise<number> {
  const res = await base.query<{ id: number }>(
    'INSERT INTO structure (nom, est_editeur) VALUES ($1, TRUE) RETURNING id',
    [nom],
  );
  return res.rows[0]!.id;
}

/** Ajoute un contact par l'API, en commercial, et renvoie son identifiant. */
async function contactNeuf(structureId: number): Promise<number> {
  const res = await request(app)
    .post(url(structureId))
    .set('Cookie', cookies['commercial']!)
    .send(COMPLET);
  expect(res.status).toBe(201);
  return res.body.id as number;
}

beforeAll(async () => {
  await base.exec(lire('../../db/migrations/001_initial.sql'));
  await base.exec(lire('../../db/migrations/002_prix_m2_repas_facultatif.sql'));
  await base.exec(lire('../../db/migrations/003_festival_archive.sql'));
  await base.exec(lire('../../db/seed/festivals-demo.sql'));
  await base.exec(lire('../../db/seed/structures-contacts-demo.sql'));
  const hache = bcrypt.hashSync(MOT_DE_PASSE, 4); // coût 4 : tests rapides
  await base.query(
    `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier)
     VALUES ('admin', $1, 5, FALSE), ('commercial', $1, 4, FALSE), ('plan', $1, 3, FALSE),
            ('jeux', $1, 2, FALSE), ('membre', $1, 1, FALSE), ('tresorier', $1, 1, TRUE)`,
    [hache],
  );
  for (const login of ['admin', 'commercial', 'plan', 'jeux', 'membre', 'tresorier']) {
    const res = await request(app)
      .post('/api/v1/auth/connexion')
      .send({ login, motDePasse: MOT_DE_PASSE });
    expect(res.status).toBe(200);
    cookies[login] = res.headers['set-cookie']![0]!.split(';')[0]!;
  }
  structureA = await structureNeuve('Structure A');
  structureB = await structureNeuve('Structure B');
});

afterAll(async () => {
  await base.close();
});

describe('droits (annexe C)', () => {
  it('refuse le visiteur sur les quatre routes (401)', async () => {
    const id = await contactNeuf(structureA);
    expect((await request(app).get(url(structureA))).status).toBe(401);
    expect((await request(app).post(url(structureA)).send(COMPLET)).status).toBe(401);
    expect((await request(app).put(url(structureA, id)).send(COMPLET)).status).toBe(401);
    expect((await request(app).delete(url(structureA, id))).status).toBe(401);
  });

  it.each([
    ['admin', 200, 201, 200, 204],
    ['commercial', 200, 201, 200, 204],
    ['tresorier', 200, 403, 403, 403],
    ['plan', 403, 403, 403, 403],
    ['jeux', 403, 403, 403, 403],
    ['membre', 403, 403, 403, 403],
  ])('%s : GET %i, POST %i, PUT %i, DELETE %i', async (login, get, post, put, supprimer) => {
    const id = await contactNeuf(structureA);
    const cookie = cookies[login]!;
    const lecture = await request(app).get(url(structureA)).set('Cookie', cookie);
    expect(lecture.status).toBe(get);
    // Non-fuite : un refus ne contient aucune donnée personnelle.
    if (get === 403) expect(JSON.stringify(lecture.body)).not.toContain(COMPLET.email);
    expect(
      (await request(app).post(url(structureA)).set('Cookie', cookie).send(COMPLET)).status,
    ).toBe(post);
    expect(
      (await request(app).put(url(structureA, id)).set('Cookie', cookie).send(COMPLET)).status,
    ).toBe(put);
    expect((await request(app).delete(url(structureA, id)).set('Cookie', cookie)).status).toBe(
      supprimer,
    );
  });
});

describe('gestion des contacts', () => {
  it('ajoute, liste par nom, modifie et supprime', async () => {
    const s = await structureNeuve('Structure cycle complet');
    const cookie = cookies['commercial']!;
    const cree = await request(app).post(url(s)).set('Cookie', cookie).send(COMPLET);
    expect(cree.status).toBe(201);
    expect(cree.body).toEqual({ id: cree.body.id, structureId: s, ...COMPLET });
    expect(cree.headers['location']).toBe(url(s, cree.body.id));

    await request(app).post(url(s)).set('Cookie', cookie).send({ nom: 'Bernard' });
    const liste = await request(app).get(url(s)).set('Cookie', cookie);
    expect(liste.body.map((c: { nom: string }) => c.nom)).toEqual(['Bernard', 'Martin']);

    // Remplacement complet : les champs facultatifs absents ou vides sont effacés.
    const modifie = await request(app)
      .put(url(s, cree.body.id))
      .set('Cookie', cookie)
      .send({ nom: '  Durand ', email: '' });
    expect(modifie.status).toBe(200);
    expect(modifie.body).toEqual({
      id: cree.body.id,
      structureId: s,
      nom: 'Durand',
      prenom: null,
      telMobile: null,
      telFixe: null,
      fonction: null,
      email: null,
    });

    const suppression = await request(app).delete(url(s, cree.body.id)).set('Cookie', cookie);
    expect(suppression.status).toBe(204);
    const reste = await request(app).get(url(s)).set('Cookie', cookie);
    expect(reste.body.map((c: { nom: string }) => c.nom)).toEqual(['Bernard']);
  });

  it('trie par nom puis prénom, sans tenir compte des majuscules', async () => {
    const s = await structureNeuve('Structure triée');
    const cookie = cookies['commercial']!;
    for (const [nom, prenom] of [
      ['Zola', 'Emma'],
      ['dupont', 'marc'],
      ['Garnier', 'Lou'],
      ['Dupont', 'Zoé'],
      ['DUPONT', 'Alice'],
    ]) {
      const cree = await request(app).post(url(s)).set('Cookie', cookie).send({ nom, prenom });
      expect(cree.status).toBe(201);
    }
    const liste = await request(app).get(url(s)).set('Cookie', cookie);
    expect(liste.body.map((c: { prenom: string }) => c.prenom)).toEqual([
      'Alice',
      'marc',
      'Zoé',
      'Lou',
      'Emma',
    ]);
  });

  it.each([
    ['sans nom', { ...COMPLET, nom: undefined }],
    ['nom vide', { ...COMPLET, nom: '   ' }],
    ['nom trop long', { ...COMPLET, nom: 'a'.repeat(81) }],
    ['e-mail invalide', { ...COMPLET, email: 'pas-une-adresse' }],
    ['e-mail sans point dans le domaine', { ...COMPLET, email: 'paul@editeur' }],
    ['téléphone trop long', { ...COMPLET, telMobile: '0'.repeat(31) }],
    ['fonction qui n’est pas un texte', { ...COMPLET, fonction: 12 }],
  ])('refuse des données invalides à l’ajout et à la modification : %s (400)', async (_, corps) => {
    const id = await contactNeuf(structureA);
    const cookie = cookies['commercial']!;
    const ajout = await request(app).post(url(structureA)).set('Cookie', cookie).send(corps);
    expect(ajout.status).toBe(400);
    expect(ajout.body.code).toBe('DONNEES_INVALIDES');
    expect(
      (await request(app).put(url(structureA, id)).set('Cookie', cookie).send(corps)).status,
    ).toBe(400);
  });

  it('répond 404 pour une structure ou un contact inconnu', async () => {
    const cookie = cookies['commercial']!;
    for (const s of [999999, 'abc']) {
      expect((await request(app).get(url(s)).set('Cookie', cookie)).status).toBe(404);
      expect((await request(app).post(url(s)).set('Cookie', cookie).send(COMPLET)).status).toBe(
        404,
      );
    }
    expect(
      (await request(app).put(url(structureA, 999999)).set('Cookie', cookie).send(COMPLET)).status,
    ).toBe(404);
    expect((await request(app).delete(url(structureA, 999999)).set('Cookie', cookie)).status).toBe(
      404,
    );
  });

  it('ne touche pas au contact d’une autre structure (404)', async () => {
    const id = await contactNeuf(structureA);
    const cookie = cookies['commercial']!;
    const put = await request(app)
      .put(url(structureB, id))
      .set('Cookie', cookie)
      .send({ nom: 'Intrus' });
    expect(put.status).toBe(404);
    expect((await request(app).delete(url(structureB, id)).set('Cookie', cookie)).status).toBe(404);
    const res = await base.query<{ nom: string }>('SELECT nom FROM contact WHERE id = $1', [id]);
    expect(res.rows).toEqual([{ nom: COMPLET.nom }]);
  });

  it('supprime les contacts avec leur structure (CASCADE)', async () => {
    const s = await structureNeuve('Structure supprimée');
    const id = await contactNeuf(s);
    await base.query('DELETE FROM structure WHERE id = $1', [s]);
    expect((await base.query('SELECT 1 FROM contact WHERE id = $1', [id])).rows).toHaveLength(0);
  });

  it('charge les contacts de démonstration', async () => {
    const res = await base.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM contact c JOIN structure s ON s.id = c.structure_id
        WHERE s.nom IN ('Éditions Lune Bleue', 'Ludikraft', 'Dé Rouge Distribution')`,
    );
    expect(res.rows[0]!.total).toBe(4);
  });
});
