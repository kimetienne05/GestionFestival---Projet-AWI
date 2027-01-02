/** GET et PUT /api/v1/reservations/:id/jeux, sur un PostgreSQL en mémoire (PGlite). */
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
  transaction: (travail) => base.transaction((tx) => travail(tx as unknown as Executeur)),
});

let planificateur = '';
let membre = '';
let commercial = '';
let url = '';
let hall = 0;
let ailleurs = 0;
const jeux: number[] = [];

async function id(sql: string, parametres: unknown[] = []): Promise<number> {
  return (await base.query<{ id: number }>(sql, parametres)).rows[0]!.id;
}

async function cookiePour(login: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/connexion')
    .send({ login, motDePasse: MOT_DE_PASSE });
  return res.headers['set-cookie']![0]!.split(';')[0]!;
}

const ligne = (jeu: number, partTable: number, zonePlanId: number | null = null) => ({
  jeuId: jeux[jeu],
  nbExemplaires: 1,
  partTable,
  zonePlanId,
});
const envoyer = (liste: object[], cookie = planificateur) =>
  request(app).put(url).set('Cookie', cookie).send({ jeux: liste });

beforeAll(async () => {
  for (const fichier of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await base.exec(readFileSync(new URL(fichier, MIGRATIONS), 'utf8'));
  }
  await base.query(
    `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau)
     VALUES ('paul', $1, 3), ('marie', $1, 1), ('claire', $1, 4)`,
    [bcrypt.hashSync(MOT_DE_PASSE, 4)],
  );
  planificateur = await cookiePour('paul');
  membre = await cookiePour('marie');
  commercial = await cookiePour('claire');

  const festival = await id(
    `INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
     VALUES ('Test', 'Montpellier', '2999-01-01', '2999-01-02', 1000) RETURNING id`,
  );
  const zoneTarifaire = (nom: string) =>
    id(
      `INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table)
       VALUES ($1, $2, 10, 100) RETURNING id`,
      [festival, nom],
    );
  const zonePlan = (zone: number, nom: string) =>
    id(
      `INSERT INTO zone_plan (festival_id, zone_tarifaire_id, nom, nb_tables)
       VALUES ($1, $2, $3, 2) RETURNING id`,
      [festival, zone, nom],
    );
  const reservee = await zoneTarifaire('Grand hall');
  hall = await zonePlan(reservee, 'Hall A');
  ailleurs = await zonePlan(await zoneTarifaire('Mezzanine'), 'Mezzanine');

  const exposant = await id(
    `INSERT INTO structure (nom, est_editeur, est_exposant)
     VALUES ('Ludikraft', TRUE, TRUE) RETURNING id`,
  );
  const reservation = await id(
    `INSERT INTO reservation (festival_id, exposant_id, createur_id, statut, validee_le)
     SELECT $1, $2, min(id), 'present', now() FROM utilisateur RETURNING id`,
    [festival, exposant],
  );
  url = `/api/v1/reservations/${reservation}/jeux`;
  await base.query(
    'INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables) VALUES ($1, $2, 3)',
    [reservation, reservee],
  );
  for (const nom of ['A', 'B', 'C']) {
    jeux.push(
      await id('INSERT INTO jeu (nom, editeur_id) VALUES ($1, $2) RETURNING id', [nom, exposant]),
    );
  }
});

afterAll(() => base.close());

describe('jeux d’une réservation', () => {
  it('ajoute des jeux sans les placer, puis les place sur une table partagée', async () => {
    expect((await envoyer([ligne(0, 0.5), ligne(1, 0.5)])).status).toBe(200);
    const res = await envoyer([ligne(0, 0.5, hall), ligne(1, 0.5, hall)]);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({ nom: 'A', partTable: 0.5, zonePlanNom: 'Hall A' });
  });

  it('refuse une zone du plan hors des zones tarifaires réservées', async () => {
    const res = await envoyer([ligne(0, 1, ailleurs)]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ZONE_PLAN_INCOMPATIBLE');
  });

  it('refuse de dépasser les tables réservées', async () => {
    const res = await envoyer([ligne(0, 2), ligne(1, 1), ligne(2, 0.5)]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TABLES_RESERVEES_DEPASSEES');
  });

  it('refuse de dépasser la zone du plan et garde l’ancienne liste', async () => {
    const res = await envoyer([ligne(0, 2, hall), ligne(1, 0.5, hall)]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CAPACITE_ZONE_DEPASSEE');
    const liste = await request(app).get(url).set('Cookie', membre);
    expect(liste.body).toHaveLength(2);
  });

  it('refuse les données invalides et les droits insuffisants', async () => {
    expect((await envoyer([ligne(0, 0)])).status).toBe(400);
    expect((await envoyer([ligne(0, 1), ligne(0, 1)])).status).toBe(400);
    expect((await envoyer([], membre)).status).toBe(403);
    expect((await request(app).get(url)).status).toBe(401);
  });

  it('refuse de retirer des tables occupées par des jeux', async () => {
    const res = await request(app).put(url.replace('/jeux', '')).set('Cookie', commercial).send({
      zones: [],
      reserveeLe: null,
      exposantSeDeplace: false,
      animationParAssociation: false,
      notes: null,
      listeJeuxDemandeeLe: null,
      listeJeuxObtenueLe: null,
      jeuxRecusLe: null,
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TABLES_RESERVEES_DEPASSEES');
    expect((await envoyer([ligne(0, 1, hall)])).status).toBe(200);
  });
  
  it('refuse une réservation non validée', async () => {
    await base.query('UPDATE reservation SET validee_le = NULL');
    const res = await envoyer([]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RESERVATION_NON_VALIDEE');
  });
});