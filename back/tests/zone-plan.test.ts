/**
 * Zones du plan d'un festival (BF3, annexe G) : /api/v1/festivals/:id/zones-plan.
 * Sur un vrai PostgreSQL en mémoire (PGlite), avec les migrations et les données de démonstration.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const MOT_DE_PASSE = 'mot-de-passe-de-test';

const base = new PGlite();
const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: 'x'.repeat(32),
  cookieSecurise: false,
  transaction: (travail) => base.transaction((tx) => travail(tx as unknown as Executeur)),
});

let admin = '';
let commercial = '';
let festivalId = 0;
let url = '';
/** Identifiants des zones tarifaires du festival 2027, par nom. */
const tarifaires: Record<string, number> = {};
/** Zone tarifaire d'un autre festival. */
let tarifaireAilleurs = 0;
let hallA = 0;

async function cookiePour(login: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/connexion')
    .send({ login, motDePasse: MOT_DE_PASSE });
  expect(res.status).toBe(200);
  return res.headers['set-cookie']![0]!.split(';')[0]!;
}

async function valeur(sql: string, parametres: unknown[] = []): Promise<number> {
  return (await base.query<{ v: number }>(sql, parametres)).rows[0]!.v;
}

/** Place des jeux de l'exposant dans une zone du plan, chacun occupant `part` table. */
async function placer(exposant: string, zoneId: number, parts: number[]): Promise<void> {
  for (const part of parts) {
    const jeu = await valeur(
      `INSERT INTO jeu (nom, editeur_id) SELECT 'Jeu de test', min(id) FROM structure RETURNING id AS v`,
    );
    await base.query(
      `INSERT INTO reservation_jeu (reservation_id, jeu_id, zone_plan_id, part_table)
       SELECT r.id, $1, $2, $3 FROM reservation r JOIN structure s ON s.id = r.exposant_id
        WHERE r.festival_id = $4 AND s.nom = $5`,
      [jeu, zoneId, part, festivalId, exposant],
    );
  }
}

const creer = (corps: object, cookie = admin) =>
  request(app).post(url).set('Cookie', cookie).send(corps);
const modifier = (id: number, corps: object) =>
  request(app).put(`${url}/${id}`).set('Cookie', admin).send(corps);
const supprimer = (id: number, chemin = url) =>
  request(app).delete(`${chemin}/${id}`).set('Cookie', admin);

beforeAll(async () => {
  for (const fichier of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await base.exec(readFileSync(new URL(fichier, MIGRATIONS), 'utf8'));
  }
  await base.exec(
    readFileSync(new URL('../../db/seed/festivals-demo.sql', import.meta.url), 'utf8'),
  );
  await base.query(
    `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('admin', $1, 5), ('claire', $1, 4)`,
    [bcrypt.hashSync(MOT_DE_PASSE, 4)], // coût 4 : tests rapides
  );
  admin = await cookiePour('admin');
  commercial = await cookiePour('claire');
  festivalId = await valeur(`SELECT id AS v FROM festival WHERE nom = 'Festival du Jeu 2027'`);
  url = `/api/v1/festivals/${festivalId}/zones-plan`;
  const zones = await base.query<{ id: number; nom: string }>(
    'SELECT id, nom FROM zone_tarifaire WHERE festival_id = $1',
    [festivalId],
  );
  for (const z of zones.rows) tarifaires[z.nom] = z.id;
  tarifaireAilleurs = await valeur(
    'SELECT min(id) AS v FROM zone_tarifaire WHERE festival_id <> $1',
    [festivalId],
  );
  hallA = await valeur(`SELECT id AS v FROM zone_plan WHERE nom = 'Hall A'`);
});

// Chaque test repart des quatre zones de la démonstration, sans jeu placé.
beforeEach(async () => {
  await base.query('DELETE FROM reservation_jeu');
  await base.query(
    `DELETE FROM zone_plan WHERE nom NOT IN ('Hall A', 'Hall B', 'Mezzanine', 'Coin des petits')`,
  );
});

afterAll(async () => {
  await base.close();
});

describe('GET /festivals/:id/zones-plan', () => {
  it('cache les zones d’un festival archivé au visiteur, pas à un compte connecté', async () => {
    await base.query('UPDATE festival SET est_archive = TRUE WHERE id = $1', [festivalId]);
    try {
      expect((await request(app).get(url)).status).toBe(404);
      expect((await request(app).get(url).set('Cookie', commercial)).status).toBe(200);
    } finally {
      await base.query('UPDATE festival SET est_archive = FALSE WHERE id = $1', [festivalId]);
    }
  });

  it('est publique et ne contient que les champs prévus', async () => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(4);
    expect(res.body[0]).toEqual({
      id: hallA,
      nom: 'Hall A',
      nbTables: 60,
      zoneTarifaireId: tarifaires['Grand hall'],
    });
  });

  it('répond 404 si le festival n’existe pas', async () => {
    expect((await request(app).get('/api/v1/festivals/99999/zones-plan')).status).toBe(404);
    expect((await request(app).get('/api/v1/festivals/abc/zones-plan')).status).toBe(404);
  });
});

describe('POST /festivals/:id/zones-plan', () => {
  const zone = () => ({ nom: 'Entrée', nbTables: 10, zoneTarifaireId: tarifaires['Grand hall'] });

  it('refuse un visiteur (401) et un commercial (403), sur chaque écriture', async () => {
    for (const [methode, chemin] of [
      ['post', url],
      ['put', `${url}/${hallA}`],
      ['delete', `${url}/${hallA}`],
    ] as const) {
      expect((await request(app)[methode](chemin).send(zone())).status).toBe(401);
      expect(
        (await request(app)[methode](chemin).set('Cookie', commercial).send(zone())).status,
      ).toBe(403);
    }
    expect((await request(app).get(url)).body).toHaveLength(4);
  });

  it('ajoute une zone, visible ensuite dans la liste', async () => {
    const res = await creer({ ...zone(), nom: '  Entrée ' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), ...zone() });
    expect(res.headers['location']).toBe(`${url}/${res.body.id}`);
    expect((await request(app).get(url)).body).toContainEqual(res.body);
  });

  it('refuse un nom déjà pris dans le festival (409)', async () => {
    const res = await creer({ ...zone(), nom: 'Hall A' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOM_DEJA_UTILISE');
  });

  it.each([
    ['un nom vide', { nom: ' ' }],
    ['un nom trop long', { nom: 'x'.repeat(81) }],
    ['zéro table', { nbTables: 0 }],
    ['un nombre de tables décimal', { nbTables: 2.5 }],
    ['un nombre de tables en texte', { nbTables: '10' }],
    ['aucune zone tarifaire', { zoneTarifaireId: undefined }],
    ['une zone tarifaire inconnue', { zoneTarifaireId: 99999 }],
  ])('refuse %s (400)', async (_cas, modification) => {
    const res = await creer({ ...zone(), ...modification });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DONNEES_INVALIDES');
  });

  it('refuse la zone tarifaire d’un autre festival (400), et répond 404 sans festival', async () => {
    expect((await creer({ ...zone(), zoneTarifaireId: tarifaireAilleurs })).status).toBe(400);
    const res = await request(app)
      .post('/api/v1/festivals/99999/zones-plan')
      .set('Cookie', admin)
      .send(zone());
    expect(res.status).toBe(404);
  });
});

describe('PUT et DELETE /festivals/:id/zones-plan/:zoneId', () => {
  let zoneId = 0;
  const zone = () => ({ nom: 'Entrée', nbTables: 10, zoneTarifaireId: tarifaires['Grand hall'] });

  beforeEach(async () => {
    zoneId = (await creer(zone())).body.id as number;
  });

  it('modifie le nom, les tables et la zone tarifaire', async () => {
    const corps = { nom: 'Accueil', nbTables: 12, zoneTarifaireId: tarifaires['Mezzanine'] };
    const res = await modifier(zoneId, corps);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: zoneId, ...corps });
  });

  it('refuse un nom déjà pris (409), une zone tarifaire d’un autre festival (400) et une zone inconnue (404)', async () => {
    expect((await modifier(zoneId, { ...zone(), nom: 'Hall A' })).body.code).toBe(
      'NOM_DEJA_UTILISE',
    );
    expect((await modifier(zoneId, { ...zone(), zoneTarifaireId: tarifaireAilleurs })).status).toBe(
      400,
    );
    expect((await modifier(99999, zone())).status).toBe(404);
  });

  it('garde assez de tables pour les jeux placés ; une réservation annulée ne compte pas', async () => {
    await placer('Éditions Lune Bleue', zoneId, [1, 0.5, 1]); // 2,5 tables : 3 au minimum
    await placer('Les Jeux du Phare', zoneId, [5]); // réservation annulée
    const refus = await modifier(zoneId, { ...zone(), nbTables: 2 });
    expect(refus.status).toBe(409);
    expect(refus.body).toMatchObject({
      code: 'CAPACITE_INSUFFISANTE',
      details: { tablesOccupees: 3 },
    });
    expect((await modifier(zoneId, { ...zone(), nbTables: 3 })).status).toBe(200);
  });

  it('ne change pas la zone tarifaire et ne supprime pas la zone quand des jeux y sont placés (409)', async () => {
    await placer('Éditions Lune Bleue', zoneId, [1]);
    const changement = await modifier(zoneId, {
      ...zone(),
      zoneTarifaireId: tarifaires['Mezzanine'],
    });
    expect(changement.status).toBe(409);
    expect(changement.body.code).toBe('ZONE_OCCUPEE');
    const suppression = await supprimer(zoneId);
    expect(suppression.status).toBe(409);
    expect(suppression.body.code).toBe('ZONE_OCCUPEE');
    expect((await request(app).get(url)).body).toContainEqual({ id: zoneId, ...zone() });
  });

  it('supprime une zone libre, puis répond 404', async () => {
    expect((await supprimer(zoneId)).status).toBe(204);
    expect((await supprimer(zoneId)).status).toBe(404);
  });

  it('répond 404 pour la zone d’un autre festival', async () => {
    const autre = await valeur('SELECT min(id) AS v FROM festival WHERE id <> $1', [festivalId]);
    expect((await supprimer(zoneId, `/api/v1/festivals/${autre}/zones-plan`)).status).toBe(404);
  });

  it('garde au moins une zone du plan par festival (409)', async () => {
    const autre = await valeur('SELECT min(id) AS v FROM festival WHERE id <> $1', [festivalId]);
    const chemin = `/api/v1/festivals/${autre}/zones-plan`;
    const tarifaire = await valeur(
      'SELECT min(id) AS v FROM zone_tarifaire WHERE festival_id = $1',
      [autre],
    );
    const res = await request(app)
      .post(chemin)
      .set('Cookie', admin)
      .send({ nom: 'Seule', nbTables: 5, zoneTarifaireId: tarifaire });
    const refus = await supprimer(res.body.id, chemin);
    expect(refus.status).toBe(409);
    expect(refus.body.code).toBe('DERNIERE_ZONE');
  });
});
