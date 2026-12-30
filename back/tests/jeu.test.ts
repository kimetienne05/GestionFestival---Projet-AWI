/**
 * API des jeux (BF6, annexe G), sur un PostgreSQL en mémoire (PGlite) avec les migrations.
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import { NOM_COOKIE_JETON } from '../src/config.js';
import type { Executeur } from '../src/db/pool.js';

const SECRET = 'secret-de-test-suffisamment-long-pour-hs256';
const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), 'utf8');

describe('API des jeux', () => {
  const base = new PGlite();
  const db = base as unknown as Executeur;
  const app = creerApp({ db, secretJwt: SECRET, cookieSecurise: false });
  // Jetons signés comme en production : authentifier relit ensuite le compte en base.
  const jetons = new Map<number, string>();
  const cookie = (niveau: number) => `${NOM_COOKIE_JETON}=${jetons.get(niveau)}`;

  async function creerCompte(niveau: number): Promise<void> {
    const login = `jeux.niveau${niveau}`;
    const res = await base.query<{ id: number }>(
      `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau)
       VALUES ($1, 'non-utilise', $2) RETURNING id`,
      [login, niveau],
    );
    const jeton = jwt.sign(
      {
        id: res.rows[0]!.id,
        login,
        niveau,
        estTresorier: false,
        authentifie_le: Math.floor(Date.now() / 1000),
      },
      SECRET,
      { algorithm: 'HS256', expiresIn: '1h' },
    );
    jetons.set(niveau, jeton);
  }

  let editeurId: number;
  let autreId: number;

  beforeAll(async () => {
    for (const fichier of [
      'migrations/001_initial.sql',
      'migrations/002_prix_m2_repas_facultatif.sql',
      'migrations/003_festival_archive.sql',
      'seed/festivals-demo.sql',
      'seed/jeux-demo.sql',
    ]) {
      await base.exec(lire(`../../db/${fichier}`));
    }
    await creerCompte(1);
    await creerCompte(2);
    const id = async (nom: string) =>
      (await base.query<{ id: number }>('SELECT id FROM structure WHERE nom = $1', [nom])).rows[0]!
        .id;
    editeurId = await id('Éditions Démo');
    autreId = await id('Diffusion Démo');
  });

  afterAll(async () => {
    await base.close();
  });

  const creer = (corps: object) =>
    request(app).post('/api/v1/jeux').set('Cookie', cookie(2)).send(corps);
  const lister = (query = '') => request(app).get(`/api/v1/jeux${query}`).set('Cookie', cookie(1));
  const noms = (corps: { elements: { nom: string }[] }) => corps.elements.map((j) => j.nom);

  it('refuse un visiteur (401) et l’écriture par un membre (403)', async () => {
    expect((await request(app).get('/api/v1/jeux')).status).toBe(401);
    expect((await request(app).get('/api/v1/types-jeu')).status).toBe(401);
    const corps = { nom: 'Interdit', editeurId };
    const routes = [
      request(app).post('/api/v1/jeux'),
      request(app).put('/api/v1/jeux/1'),
      request(app).delete('/api/v1/jeux/1'),
    ];
    for (const route of routes) {
      expect((await route.set('Cookie', cookie(1)).send(corps)).status).toBe(403);
    }
  });

  it('liste les types de jeu', async () => {
    const res = await request(app).get('/api/v1/types-jeu').set('Cookie', cookie(1));
    expect(res.status).toBe(200);
    expect(res.body.map((t: { libelle: string }) => t.libelle)).toEqual([
      'Ambiance',
      'Experts',
      'Tout public',
    ]);
  });

  it('trie par nom, type et âge', async () => {
    expect(noms((await lister()).body)).toEqual([
      'Comptoirs',
      'Les Tuiles du Lez',
      'Marché nocturne',
    ]);
    expect(noms((await lister('?tri=type')).body)).toEqual([
      'Marché nocturne',
      'Comptoirs',
      'Les Tuiles du Lez',
    ]);
    expect(noms((await lister('?tri=age&ordre=desc')).body)).toEqual([
      'Comptoirs',
      'Marché nocturne',
      'Les Tuiles du Lez',
    ]);
  });

  it('filtre par éditeur et pagine', async () => {
    expect((await lister(`?editeur=${autreId}`)).body).toEqual({ elements: [], total: 0 });
    const res = await lister(`?editeur=${editeurId}&taille=1&page=2`);
    expect(res.body.total).toBe(3);
    expect(noms(res.body)).toEqual(['Les Tuiles du Lez']);
  });

  it.each(['tri=prix', 'ordre=haut', 'editeur=abc', 'page=0'])(
    'refuse un paramètre invalide (%s)',
    async (q) => {
      expect((await lister(`?${q}`)).status).toBe(400);
    },
  );

  it('crée, lit, modifie et supprime un jeu', async () => {
    const res = await creer({ nom: '  Nouveau  ', editeurId, ageMin: 6, ageMax: 99 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nom: 'Nouveau', distributeur: null, type: null });
    const url = `/api/v1/jeux/${res.body.id}`;
    expect(res.headers['location']).toBe(url);

    const modifie = await request(app)
      .put(url)
      .set('Cookie', cookie(2))
      .send({ nom: 'Renommé', editeurId, distributeurId: autreId });
    expect(modifie.status).toBe(200);
    expect(modifie.body).toMatchObject({ nom: 'Renommé', ageMin: null });

    expect((await request(app).delete(url).set('Cookie', cookie(2))).status).toBe(204);
    expect((await request(app).get(url).set('Cookie', cookie(1))).status).toBe(404);
  });

  it.each([
    ['nom absent', { nom: '' }],
    ['âges inversés', { ageMin: 12, ageMax: 8 }],
    ['joueurs inversés', { nbJoueursMin: 5, nbJoueursMax: 2 }],
    ['zéro joueur', { nbJoueursMin: 0 }],
    ['éditeur inconnu', { editeurId: 999999 }],
    ['type inconnu', { typeJeuId: 999999 }],
  ])('refuse un jeu invalide (%s)', async (_cas, champs) => {
    const res = await creer({ nom: 'Test', editeurId, ...champs });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DONNEES_INVALIDES');
  });

  it('refuse un éditeur ou un distributeur sans le bon rôle', async () => {
    expect((await creer({ nom: 'Test', editeurId: autreId })).status).toBe(400);
    expect((await creer({ nom: 'Test', editeurId, distributeurId: editeurId })).status).toBe(400);
  });

  it('refuse (409) de supprimer un jeu présenté sur un festival', async () => {
    const { id } = (await lister()).body.elements[0];
    await base.query(
      `INSERT INTO reservation_jeu (reservation_id, jeu_id)
       SELECT min(id), $1 FROM reservation`,
      [id],
    );
    const res = await request(app).delete(`/api/v1/jeux/${id}`).set('Cookie', cookie(2));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('JEU_PRESENTE');
  });
});
