/**
 * Validation et forme publique d'une réservation (#56, ADR-002, BF16, BF17), sur un PostgreSQL en
 * mémoire (PGlite). Tests de non-fuite : à ne jamais supprimer ni affaiblir.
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
const URL_API = '/api/v1/reservations';

const base = new PGlite();
const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: 'x'.repeat(32),
  cookieSecurise: false,
  transaction: (travail) => base.transaction((tx) => travail(tx as unknown as Executeur)),
});

const COMPTES = { membre: 1, jeux: 2, plan: 3, commercial: 4, admin: 5, tresorier: 1 } as const;
type Compte = keyof typeof COMPTES;
const INFERIEURS = ['membre', 'jeux', 'plan'] as const;
const COMPLETS = ['commercial', 'admin', 'tresorier'] as const;
const cookies = {} as Record<Compte, string>;

// Réservations créées avant chaque test, dans le festival 1.
const VALIDEE = 1;
const NON_VALIDEE = 2;
const SANS_TABLE = 3;

/** Tout ce qu'un rôle inférieur reçoit : un champ ajouté ici doit être autorisé par l'ADR-002. */
const FORME_PUBLIQUE = {
  id: VALIDEE,
  festivalId: 1,
  exposant: { id: 1, nom: 'Lune' },
  zones: [{ zoneId: 1, nom: 'Hall', nbTables: 3 }],
};

const lire = (chemin: string, compte: Compte) =>
  request(app).get(`${URL_API}${chemin}`).set('Cookie', cookies[compte]);
const valider = (id: number, compte: Compte = 'commercial') =>
  request(app).patch(`${URL_API}/${id}/validation`).set('Cookie', cookies[compte]);
const mettreStatut = (id: number, statut: string) =>
  base.query('UPDATE reservation SET statut = $1 WHERE id = $2', [statut, id]);

beforeAll(async () => {
  for (const f of readdirSync(MIGRATIONS).sort()) {
    await base.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  }
  const hache = bcrypt.hashSync(MOT_DE_PASSE, 4); // coût 4 : tests rapides
  for (const [login, niveau] of Object.entries(COMPTES)) {
    await base.query(
      'INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier) VALUES ($1, $2, $3, $4)',
      [login, hache, niveau, login === 'tresorier'],
    );
    const res = await request(app)
      .post('/api/v1/auth/connexion')
      .send({ login, motDePasse: MOT_DE_PASSE });
    cookies[login as Compte] = res.headers['set-cookie']![0]!.split(';')[0]!;
  }
});

beforeEach(async () => {
  await base.exec(`
    TRUNCATE festival, structure RESTART IDENTITY CASCADE;
    INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2)
    VALUES ('A', 'Ici', CURRENT_DATE + 30, CURRENT_DATE + 31, 400, 4);
    INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table) VALUES (1, 'Hall', 60, 777);
    INSERT INTO structure (nom, est_exposant) VALUES ('Lune', TRUE), ('Phare', TRUE), ('Vide', TRUE);
    INSERT INTO reservation (festival_id, exposant_id, createur_id, statut, notes, remise_montant,
                             reservee_le, liste_jeux_demandee_le, validee_le)
    VALUES (1, 1, 1, 'present', 'SECRET négociation', 55, '2026-12-01', '2026-12-02', now()),
           (1, 2, 1, 'discussion', 'SECRET hésite', 0, NULL, NULL, NULL),
           (1, 3, 1, 'contacte', NULL, 0, NULL, NULL, NULL);
    INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables, surface_m2)
    VALUES (1, 1, 3, 10), (2, 1, 2, NULL);
  `);
});

afterAll(async () => {
  await base.close();
});

describe('non-fuite des informations commerciales', () => {
  it.each(INFERIEURS)('%s : seulement les champs autorisés, dans le détail', async (compte) => {
    const res = await lire(`/${VALIDEE}`, compte);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(FORME_PUBLIQUE);
    expect(res.text).not.toMatch(/SECRET|777|55\.00|2026-12|present/);
  });

  it.each(INFERIEURS)('%s : la liste et son total ignorent les non validées', async (compte) => {
    const res = await lire('?festival=1', compte);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ elements: [FORME_PUBLIQUE], total: 1 });
  });

  it.each(INFERIEURS)(
    '%s : non validée et inconnue donnent la même réponse 404',
    async (compte) => {
      const cachee = await lire(`/${NON_VALIDEE}`, compte);
      const inconnue = await lire('/99999', compte);
      expect(cachee.status).toBe(404);
      expect(cachee.body).toEqual(inconnue.body);
    },
  );

  it.each(['annulee', 'sera_absent', 'considere_absent'])(
    'une réservation validée puis « %s » disparaît pour les rôles inférieurs',
    async (statut) => {
      await mettreStatut(VALIDEE, statut);
      expect((await lire(`/${VALIDEE}`, 'plan')).status).toBe(404);
      expect((await lire('?festival=1', 'plan')).body).toEqual({ elements: [], total: 0 });
      expect((await lire(`/${VALIDEE}`, 'commercial')).body.statut).toBe(statut);
    },
  );

  it.each(['statut', 'creeLe'])('refuse (400) le tri par %s, qui le révélerait', async (tri) => {
    expect((await lire(`?festival=1&tri=${tri}`, 'plan')).status).toBe(400);
    expect((await lire(`?festival=1&tri=${tri}`, 'commercial')).status).toBe(200);
  });

  it.each(COMPLETS)('%s : voit tout, validé ou non', async (compte) => {
    const liste = await lire('?festival=1', compte);
    expect(liste.body.total).toBe(3);
    expect(liste.body.elements).toHaveLength(3);
    expect((await lire(`/${NON_VALIDEE}`, compte)).body).toMatchObject({
      statut: 'discussion',
      notes: 'SECRET hésite',
      valideeLe: null,
      prix: { total: '1554.00' },
    });
  });

  it('visiteur : 401', async () => {
    expect((await request(app).get(`${URL_API}/${VALIDEE}`)).status).toBe(401);
    expect((await request(app).get(`${URL_API}?festival=1`)).status).toBe(401);
  });
});

describe('PATCH /reservations/:id/validation', () => {
  it('rend la réservation visible sans changer son statut', async () => {
    expect((await lire(`/${NON_VALIDEE}`, 'plan')).status).toBe(404);
    const res = await valider(NON_VALIDEE);
    expect(res.status).toBe(200);
    expect(res.body.statut).toBe('discussion');
    expect(Date.parse(res.body.valideeLe)).not.toBeNaN();
    expect((await lire(`/${NON_VALIDEE}`, 'plan')).body).toEqual({
      id: NON_VALIDEE,
      festivalId: 1,
      exposant: { id: 2, nom: 'Phare' },
      zones: [{ zoneId: 1, nom: 'Hall', nbTables: 2 }],
    });
  });

  it('valider deux fois garde la première date', async () => {
    const premiere = await valider(NON_VALIDEE, 'admin');
    const seconde = await valider(NON_VALIDEE);
    expect(seconde.status).toBe(200);
    expect(seconde.body).toEqual(premiere.body);
  });

  it.each(['annulee', 'sera_absent', 'considere_absent'])(
    'refuse (409) une réservation « %s »',
    async (statut) => {
      await mettreStatut(NON_VALIDEE, statut);
      const res = await valider(NON_VALIDEE);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('RESERVATION_INACTIVE');
      expect((await lire(`/${NON_VALIDEE}`, 'commercial')).body.valideeLe).toBeNull();
    },
  );

  it('refuse (409) une réservation sans table', async () => {
    const res = await valider(SANS_TABLE);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RESERVATION_SANS_TABLE');
  });

  it('réservé au commercial et à l’administrateur ; 404 si elle est inconnue', async () => {
    for (const compte of [...INFERIEURS, 'tresorier'] as const) {
      expect((await valider(NON_VALIDEE, compte)).status).toBe(403);
    }
    expect((await valider(99999)).status).toBe(404);
    expect((await lire(`/${NON_VALIDEE}`, 'commercial')).body.valideeLe).toBeNull();
  });
});
