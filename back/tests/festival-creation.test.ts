/**
 * POST /api/v1/festivals (UC1, administrateur) : création d'un festival, avec ou sans copie.
 * Sur un vrai PostgreSQL en mémoire (PGlite), avec la migration et les données de démonstration.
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
  // La transaction de PGlite remplace celle du pool pg.
  transaction: (travail) => base.transaction((tx) => travail(tx as unknown as Executeur)),
});

/** Se connecte par l'API et renvoie le cookie de session. */
async function cookiePour(login: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/connexion')
    .send({ login, motDePasse: MOT_DE_PASSE });
  expect(res.status).toBe(200);
  return res.headers['set-cookie']![0]!.split(';')[0]!;
}

const NOUVEAU = {
  nom: 'Festival du Jeu 2028',
  lieu: 'Montpellier, Corum',
  dateDebut: '2028-03-10',
  dateFin: '2028-03-12',
  surfaceTotaleM2: 3600,
  tailleTableM2: 4,
  prixRepas: '14.00',
  zones: [
    {
      nom: 'Grand hall',
      capacite: 130,
      prixTable: '125.00',
      remisePrecommandePct: 10,
      dateLimiteRemise: '2027-12-31',
    },
    { nom: 'Mezzanine', capacite: 40, prixTable: '150' },
  ],
};

let admin = '';
let commercial = '';

beforeAll(async () => {
  await base.exec(lire('../../db/migrations/001_initial.sql'));
  await base.exec(lire('../../db/migrations/002_prix_m2_repas_facultatif.sql'));
  await base.exec(lire('../../db/migrations/003_festival_archive.sql'));
  await base.exec(lire('../../db/seed/festivals-demo.sql'));
  const hache = bcrypt.hashSync(MOT_DE_PASSE, 4); // coût 4 : tests rapides
  await base.query(
    `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('admin', $1, 5), ('claire', $1, 4)`,
    [hache],
  );
  admin = await cookiePour('admin');
  commercial = await cookiePour('claire');
});

afterAll(async () => {
  await base.close();
});

describe('POST /api/v1/festivals', () => {
  it('refuse un visiteur (401) et un commercial (403) : création réservée à l’administrateur', async () => {
    expect((await request(app).post('/api/v1/festivals').send(NOUVEAU)).status).toBe(401);
    expect(
      (await request(app).post('/api/v1/festivals').set('Cookie', commercial).send(NOUVEAU)).status,
    ).toBe(403);
  });

  it('crée le festival et ses zones, qui apparaît en tête de la liste', async () => {
    const res = await request(app).post('/api/v1/festivals').set('Cookie', admin).send(NOUVEAU);
    expect(res.status).toBe(201);
    expect(res.headers['location']).toBe(`/api/v1/festivals/${res.body.id}`);
    expect(res.body).toMatchObject({
      nom: 'Festival du Jeu 2028',
      dateDebut: '2028-03-10',
      zones: [
        { nom: 'Grand hall', capacite: 130, tablesRestantes: 130 },
        { nom: 'Mezzanine', capacite: 40, tablesRestantes: 40 },
      ],
    });
    const liste = await request(app).get('/api/v1/festivals');
    expect(liste.body.elements[0].nom).toBe('Festival du Jeu 2028'); // le dernier créé
    const prix = await base.query<{ prix_table: string }>(
      `SELECT prix_table::text FROM zone_tarifaire WHERE nom = 'Mezzanine' AND festival_id = $1`,
      [res.body.id],
    );
    expect(prix.rows[0]!.prix_table).toBe('150.00');
  });

  it('refuse un nom déjà pris (409)', async () => {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({ ...NOUVEAU, nom: 'Festival du Jeu 2027' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOM_DEJA_UTILISE');
  });

  it.each([
    ['une date de fin avant le début', { dateFin: '2028-03-01' }],
    ['une date qui n’existe pas', { dateDebut: '2028-02-31' }],
    ['aucune zone', { zones: [] }],
    [
      'deux zones du même nom',
      { zones: [NOUVEAU.zones[0], { ...NOUVEAU.zones[1], nom: 'grand hall' }] },
    ],
    ['un prix mal écrit', { zones: [{ ...NOUVEAU.zones[0], prixTable: '12,50' }] }],
    ['une capacité nulle', { zones: [{ ...NOUVEAU.zones[0], capacite: 0 }] }],
    ['un nom vide', { nom: '   ' }],
  ])('refuse %s (400)', async (_cas, modification) => {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({ ...NOUVEAU, nom: `Essai ${Math.random()}`, ...modification });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DONNEES_INVALIDES');
  });

  it('copie un festival : paramétrage et zones repris, un dossier « pas contacté » par exposant', async () => {
    const source = await base.query<{ id: number }>(
      `SELECT id FROM festival WHERE nom = 'Festival du Jeu 2027'`,
    );
    const res = await request(app).post('/api/v1/festivals').set('Cookie', admin).send({
      nom: 'Festival du Jeu 2029',
      lieu: 'Montpellier, Corum',
      dateDebut: '2029-03-09',
      dateFin: '2029-03-11',
      copieDe: source.rows[0]!.id,
    });
    expect(res.status).toBe(201);
    // Zones reprises, toutes libres (aucune table réservée n'est recopiée)
    expect(
      res.body.zones.map((z: { nom: string; tablesRestantes: number }) => [
        z.nom,
        z.tablesRestantes,
      ]),
    ).toEqual([
      ['Grand hall', 120],
      ['Mezzanine', 40],
      ['Espace enfants', 30],
    ]);
    const param = await base.query<{ surface_totale_m2: number; prix_repas: string }>(
      `SELECT surface_totale_m2, prix_repas::text FROM festival WHERE id = $1`,
      [res.body.id],
    );
    expect(param.rows[0]).toEqual({ surface_totale_m2: 3500, prix_repas: '13.50' });
    // La date limite de remise est à ressaisir
    const limites = await base.query(
      `SELECT 1 FROM zone_tarifaire WHERE festival_id = $1 AND date_limite_remise IS NOT NULL`,
      [res.body.id],
    );
    expect(limites.rows).toHaveLength(0);
    // Un dossier par exposant du festival source, au statut « pas contacté », sans tables
    const dossiers = await base.query<{ statut: string; n: number }>(
      `SELECT statut, count(*)::int AS n FROM reservation WHERE festival_id = $1 GROUP BY statut`,
      [res.body.id],
    );
    expect(dossiers.rows).toEqual([{ statut: 'pas_contacte', n: 7 }]);
    const tables = await base.query(
      `SELECT 1 FROM reservation_zone rz JOIN reservation r ON r.id = rz.reservation_id WHERE r.festival_id = $1`,
      [res.body.id],
    );
    expect(tables.rows).toHaveLength(0);
  });

  it('refuse une copie d’un festival qui n’existe pas (404) et des zones envoyées avec copieDe (400)', async () => {
    const base404 = {
      nom: 'Copie fantôme',
      lieu: 'Nulle part',
      dateDebut: '2030-01-01',
      dateFin: '2030-01-02',
    };
    expect(
      (
        await request(app)
          .post('/api/v1/festivals')
          .set('Cookie', admin)
          .send({ ...base404, copieDe: 999 })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/v1/festivals')
          .set('Cookie', admin)
          .send({ ...base404, copieDe: 1, zones: NOUVEAU.zones })
      ).status,
    ).toBe(400);
  });

  it('n’écrit rien si une étape échoue (transaction)', async () => {
    const avant = await base.query<{ n: number }>(`SELECT count(*)::int AS n FROM festival`);
    // Contrainte ajoutée pour l'essai : la zone est refusée par la base après l'insertion du festival
    await base.exec(
      `ALTER TABLE zone_tarifaire ADD CONSTRAINT essai_capacite CHECK (capacite < 1000)`,
    );
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({
        ...NOUVEAU,
        nom: 'Festival trop grand',
        zones: [{ ...NOUVEAU.zones[0], capacite: 5000 }],
      });
    await base.exec(`ALTER TABLE zone_tarifaire DROP CONSTRAINT essai_capacite`);
    expect(res.status).toBe(500);
    const apres = await base.query<{ n: number }>(`SELECT count(*)::int AS n FROM festival`);
    expect(apres.rows[0]!.n).toBe(avant.rows[0]!.n); // le festival inséré a été annulé avec la zone
  });
});

describe('prix au m² et repas facultatif (migration 002)', () => {
  it('calcule le prix au m² par défaut (prix de la table / 4,5) ou garde celui qui est saisi', async () => {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({
        ...NOUVEAU,
        nom: 'Festival prix m2',
        zones: [
          { nom: 'A', capacite: 10, prixTable: '90' },
          { nom: 'B', capacite: 10, prixTable: '100', prixM2: '30' },
        ],
      });
    expect(res.status).toBe(201);
    const zones = await request(app)
      .get(`/api/v1/festivals/${res.body.id}/zones-tarifaires`)
      .set('Cookie', admin);
    expect(zones.body.map((z: { prixM2: string }) => z.prixM2)).toEqual(['20.00', '30.00']);
  });

  it('accepte un festival sans repas (prixRepas null)', async () => {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({ ...NOUVEAU, nom: 'Festival sans repas', prixRepas: null });
    expect(res.status).toBe(201);
    const ligne = await base.query<{ prix_repas: string | null }>(
      `SELECT prix_repas FROM festival WHERE id = $1`,
      [res.body.id],
    );
    expect(ligne.rows[0]!.prix_repas).toBeNull();
  });

  it('remplit le prix au m² des zones existantes et des insertions qui ne le donnent pas', async () => {
    const res = await base.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM zone_tarifaire WHERE prix_m2 IS NULL`,
    );
    expect(res.rows[0]!.n).toBe(0);
  });
});

describe('archivage d’un festival (PATCH /festivals/:id/archivage, migration 003)', () => {
  it('crée un festival non archivé', async () => {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({ ...NOUVEAU, nom: 'Festival neuf archivage' });
    expect(res.body.estArchive).toBe(false);
  });

  it('archive puis désarchive un festival : caché au visiteur, visible avec un compte', async () => {
    const id = (
      await request(app)
        .post('/api/v1/festivals')
        .set('Cookie', admin)
        .send({ ...NOUVEAU, nom: 'Festival à archiver' })
    ).body.id as number;
    const url = `/api/v1/festivals/${id}/archivage`;

    const archive = await request(app).patch(url).set('Cookie', admin).send({ estArchive: true });
    expect(archive.status).toBe(200);
    expect(archive.body).toMatchObject({ id, estArchive: true, nom: 'Festival à archiver' });

    type Reponse = { total: number; elements: { id: number; estArchive: boolean }[] };
    const connecte = (
      await request(app).get('/api/v1/festivals?taille=100').set('Cookie', commercial)
    ).body as Reponse;
    expect(connecte.elements.find((f) => f.id === id)?.estArchive).toBe(true);

    // Le visiteur ne le voit plus : ni dans la liste ni dans le total, ni par son adresse.
    const visiteur = (await request(app).get('/api/v1/festivals?taille=100')).body as Reponse;
    expect(visiteur.elements.some((f) => f.estArchive)).toBe(false);
    expect(visiteur.total).toBe(connecte.total - 1);
    expect(visiteur.elements).toHaveLength(visiteur.total);
    for (const chemin of ['', '/zones-tarifaires']) {
      const adresse = `/api/v1/festivals/${id}${chemin}`;
      expect((await request(app).get(adresse)).status).toBe(404);
      expect((await request(app).get(adresse).set('Cookie', commercial)).status).toBe(200);
    }

    // L'étiquette ne verrouille rien : le festival archivé reste modifiable.
    const modifie = await request(app).put(`/api/v1/festivals/${id}`).set('Cookie', admin).send({
      nom: 'Festival à archiver',
      lieu: 'Nîmes',
      dateDebut: '2028-03-10',
      dateFin: '2028-03-12',
      surfaceTotaleM2: 3600,
      tailleTableM2: 4,
      prixRepas: null,
    });
    expect(modifie.status).toBe(200);
    expect(modifie.body.estArchive).toBe(true);

    const desarchive = await request(app)
      .patch(url)
      .set('Cookie', admin)
      .send({ estArchive: false });
    expect(desarchive.body.estArchive).toBe(false);
    expect((await request(app).get(`/api/v1/festivals/${id}`)).status).toBe(200);
  });

  it('refuse un visiteur (401), un commercial (403), un corps invalide (400) et un festival inconnu (404)', async () => {
    const url = '/api/v1/festivals/1/archivage';
    expect((await request(app).patch(url).send({ estArchive: true })).status).toBe(401);
    expect(
      (await request(app).patch(url).set('Cookie', commercial).send({ estArchive: true })).status,
    ).toBe(403);
    expect(
      (await request(app).patch(url).set('Cookie', admin).send({ estArchive: 'oui' })).status,
    ).toBe(400);
    expect((await request(app).patch(url).set('Cookie', admin).send({})).status).toBe(400);
    expect(
      (
        await request(app)
          .patch('/api/v1/festivals/99999/archivage')
          .set('Cookie', admin)
          .send({ estArchive: true })
      ).status,
    ).toBe(404);
  });
});

describe('zones tarifaires d’un festival', () => {
  async function festivalNeuf(nom: string): Promise<number> {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({ ...NOUVEAU, nom });
    return res.body.id as number;
  }

  it('liste les zones : forme publique pour le visiteur, prix pour un compte connecté ; 404 si le festival n’existe pas', async () => {
    const id = await festivalNeuf('Festival zones liste');
    const visiteur = await request(app).get(`/api/v1/festivals/${id}/zones-tarifaires`);
    expect(visiteur.status).toBe(200);
    expect(visiteur.body[0]).toEqual({
      id: expect.any(Number),
      nom: 'Grand hall',
      capacite: 130,
      tablesRestantes: 130,
    });
    const connecte = await request(app)
      .get(`/api/v1/festivals/${id}/zones-tarifaires`)
      .set('Cookie', commercial);
    expect(connecte.body[0]).toMatchObject({
      prixTable: '125.00',
      prixM2: '27.78',
      nbReservations: 0,
    });
    expect((await request(app).get('/api/v1/festivals/99999/zones-tarifaires')).status).toBe(404);
  });

  it('ajoute une zone (administrateur seulement) et refuse un nom déjà pris (409)', async () => {
    const id = await festivalNeuf('Festival zones ajout');
    const zone = { nom: 'Terrasse', capacite: 12, prixTable: '45' };
    expect(
      (
        await request(app)
          .post(`/api/v1/festivals/${id}/zones-tarifaires`)
          .set('Cookie', commercial)
          .send(zone)
      ).status,
    ).toBe(403);
    const res = await request(app)
      .post(`/api/v1/festivals/${id}/zones-tarifaires`)
      .set('Cookie', admin)
      .send(zone);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      nom: 'Terrasse',
      capacite: 12,
      prixTable: '45.00',
      prixM2: '10.00',
      tablesRestantes: 12,
    });
    const doublon = await request(app)
      .post(`/api/v1/festivals/${id}/zones-tarifaires`)
      .set('Cookie', admin)
      .send(zone);
    expect(doublon.status).toBe(409);
  });

  it('supprime une zone sans réservation, refuse la dernière zone et une zone réservée (409)', async () => {
    const id = await festivalNeuf('Festival zones suppression');
    const zones = (
      await request(app).get(`/api/v1/festivals/${id}/zones-tarifaires`).set('Cookie', admin)
    ).body as { id: number }[];
    expect(
      (
        await request(app)
          .delete(`/api/v1/festivals/${id}/zones-tarifaires/${zones[1]!.id}`)
          .set('Cookie', admin)
      ).status,
    ).toBe(204);
    const derniere = await request(app)
      .delete(`/api/v1/festivals/${id}/zones-tarifaires/${zones[0]!.id}`)
      .set('Cookie', admin);
    expect(derniere.status).toBe(409);
    expect(derniere.body.code).toBe('DERNIERE_ZONE');

    // Zone réservée dans les données de démonstration
    const reservee = await base.query<{ festival_id: number; id: number }>(
      `SELECT z.festival_id, z.id FROM zone_tarifaire z JOIN reservation_zone rz ON rz.zone_tarifaire_id = z.id LIMIT 1`,
    );
    const { festival_id, id: zoneId } = reservee.rows[0]!;
    const res = await request(app)
      .delete(`/api/v1/festivals/${festival_id}/zones-tarifaires/${zoneId}`)
      .set('Cookie', admin);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ZONE_RESERVEE');
  });

  it('modifie une zone (administrateur seulement) ; sans prixM2, le prix par défaut est recalculé', async () => {
    const id = await festivalNeuf('Festival zones modification');
    const [grandHall] = (await request(app).get(`/api/v1/festivals/${id}/zones-tarifaires`))
      .body as { id: number }[];
    const url = `/api/v1/festivals/${id}/zones-tarifaires/${grandHall!.id}`;
    const zone = {
      nom: 'Grand hall nord',
      capacite: 150,
      prixTable: '90',
      remisePrecommandePct: 5,
      dateLimiteRemise: '2028-01-15',
    };

    expect((await request(app).put(url).send(zone)).status).toBe(401);
    expect((await request(app).put(url).set('Cookie', commercial).send(zone)).status).toBe(403);

    const res = await request(app).put(url).set('Cookie', admin).send(zone);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: grandHall!.id,
      nom: 'Grand hall nord',
      capacite: 150,
      tablesRestantes: 150,
      prixTable: '90.00',
      prixM2: '20.00',
      remisePrecommandePct: 5,
      dateLimiteRemise: '2028-01-15',
    });
  });

  it('refuse un nom déjà pris (409), des données invalides (400) et une zone inconnue (404)', async () => {
    const id = await festivalNeuf('Festival zones modification refusée');
    const zones = (await request(app).get(`/api/v1/festivals/${id}/zones-tarifaires`)).body as {
      id: number;
    }[];
    const url = `/api/v1/festivals/${id}/zones-tarifaires/${zones[0]!.id}`;
    const doublon = await request(app)
      .put(url)
      .set('Cookie', admin)
      .send({ nom: 'Mezzanine', capacite: 10, prixTable: '10' });
    expect(doublon.status).toBe(409);
    expect(doublon.body.code).toBe('NOM_DEJA_UTILISE');
    expect(
      (
        await request(app)
          .put(url)
          .set('Cookie', admin)
          .send({ nom: 'X', capacite: 0, prixTable: '10' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .put(`/api/v1/festivals/${id}/zones-tarifaires/99999`)
          .set('Cookie', admin)
          .send({ nom: 'X', capacite: 1, prixTable: '10' })
      ).status,
    ).toBe(404);
  });

  it('refuse une capacité inférieure aux tables déjà réservées dans la zone (409)', async () => {
    const res = await base.query<{
      festival_id: number;
      id: number;
      nom: string;
      prix_table: string;
      tables: number;
    }>(
      `SELECT z.festival_id, z.id, z.nom, z.prix_table::text AS prix_table, SUM(rz.nb_tables)::int AS tables
               FROM zone_tarifaire z
               JOIN reservation_zone rz ON rz.zone_tarifaire_id = z.id
               JOIN v_reservation_statut v ON v.id = rz.reservation_id
              WHERE v.statut_effectif NOT IN ('annulee', 'sera_absent', 'considere_absent')
              GROUP BY z.id HAVING SUM(rz.nb_tables) > 0 LIMIT 1`,
    );
    const z = res.rows[0]!;
    const url = `/api/v1/festivals/${z.festival_id}/zones-tarifaires/${z.id}`;
    const corps = { nom: z.nom, prixTable: z.prix_table };

    expect(z.tables).toBeGreaterThan(1); // données de démonstration
    const trop = await request(app)
      .put(url)
      .set('Cookie', admin)
      .send({ ...corps, capacite: z.tables - 1 });
    expect(trop.status).toBe(409);
    expect(trop.body).toMatchObject({
      code: 'CAPACITE_INSUFFISANTE',
      details: { tablesReservees: z.tables },
    });
    const juste = await request(app)
      .put(url)
      .set('Cookie', admin)
      .send({ ...corps, capacite: z.tables });
    expect(juste.status).toBe(200);
    expect(juste.body.tablesRestantes).toBe(0);
  });

  it('répond 404 pour une zone d’un autre festival', async () => {
    const a = await festivalNeuf('Festival zones A');
    const b = await festivalNeuf('Festival zones B');
    const zonesB = (await request(app).get(`/api/v1/festivals/${b}/zones-tarifaires`)).body as {
      id: number;
    }[];
    expect(
      (
        await request(app)
          .delete(`/api/v1/festivals/${a}/zones-tarifaires/${zonesB[0]!.id}`)
          .set('Cookie', admin)
      ).status,
    ).toBe(404);
  });
});

describe('détail et modification d’un festival (GET et PUT /festivals/:id)', () => {
  const MODIFIE = {
    nom: 'Festival modifié',
    lieu: 'Montpellier, Parc des expositions',
    dateDebut: '2028-04-07',
    dateFin: '2028-04-09',
    surfaceTotaleM2: 4200,
    tailleTableM2: 3.5,
    prixRepas: null,
  };

  async function festivalNeuf(nom: string): Promise<number> {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({ ...NOUVEAU, nom });
    return res.body.id as number;
  }

  it('donne la forme publique au visiteur et les paramètres à un compte connecté ; 404 sinon', async () => {
    const id = await festivalNeuf('Festival détail');
    const visiteur = await request(app).get(`/api/v1/festivals/${id}`);
    expect(visiteur.status).toBe(200);
    // Liste blanche (ADR-002) : ni surface, ni taille de table, ni prix du repas pour le visiteur.
    expect(Object.keys(visiteur.body).sort()).toEqual([
      'creeLe',
      'dateDebut',
      'dateFin',
      'estArchive',
      'id',
      'lieu',
      'nom',
      'zones',
    ]);
    expect(visiteur.body.zones[0]).toEqual({
      id: expect.any(Number),
      nom: 'Grand hall',
      capacite: 130,
      tablesRestantes: 130,
    });

    const connecte = await request(app).get(`/api/v1/festivals/${id}`).set('Cookie', commercial);
    expect(connecte.body).toMatchObject({
      surfaceTotaleM2: 3600,
      tailleTableM2: 4,
      prixRepas: '14.00',
    });

    expect((await request(app).get('/api/v1/festivals/99999')).status).toBe(404);
    expect((await request(app).get('/api/v1/festivals/abc')).status).toBe(404);
  });

  it('refuse un visiteur (401) et un commercial (403) : modification réservée à l’administrateur', async () => {
    const id = await festivalNeuf('Festival droits modification');
    expect((await request(app).put(`/api/v1/festivals/${id}`).send(MODIFIE)).status).toBe(401);
    expect(
      (await request(app).put(`/api/v1/festivals/${id}`).set('Cookie', commercial).send(MODIFIE))
        .status,
    ).toBe(403);
  });

  it('modifie informations et paramètres sans toucher aux zones', async () => {
    const id = await festivalNeuf('Festival à modifier');
    const res = await request(app)
      .put(`/api/v1/festivals/${id}`)
      .set('Cookie', admin)
      .send(MODIFIE);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ...MODIFIE,
      id,
      zones: [{ nom: 'Grand hall' }, { nom: 'Mezzanine' }],
    });

    const relu = await request(app).get(`/api/v1/festivals/${id}`).set('Cookie', admin);
    expect(relu.body).toMatchObject(MODIFIE);
    const avecRepas = await request(app)
      .put(`/api/v1/festivals/${id}`)
      .set('Cookie', admin)
      .send({ ...MODIFIE, prixRepas: '15.5' });
    expect(avecRepas.body.prixRepas).toBe('15.50');
  });

  it('refuse des données invalides (400), un nom déjà pris (409) et un festival inexistant (404)', async () => {
    const id = await festivalNeuf('Festival modification refusée');
    const envoyer = (corps: object, cible = id) =>
      request(app).put(`/api/v1/festivals/${cible}`).set('Cookie', admin).send(corps);

    expect((await envoyer({ ...MODIFIE, dateFin: '2028-04-01' })).status).toBe(400);
    expect((await envoyer({ ...MODIFIE, lieu: '  ' })).status).toBe(400);
    expect((await envoyer({ ...MODIFIE, tailleTableM2: 0 })).status).toBe(400);
    const { prixRepas: _p, ...sansRepas } = MODIFIE;
    expect((await envoyer(sansRepas)).status).toBe(400);
    expect((await envoyer({ ...MODIFIE, zones: [] })).status).toBe(400);

    const doublon = await envoyer({ ...MODIFIE, nom: 'Festival du Jeu 2026' });
    expect(doublon.status).toBe(409);
    expect(doublon.body.code).toBe('NOM_DEJA_UTILISE');

    expect((await envoyer(MODIFIE, 99999)).status).toBe(404);
  });

  /** Festival de démonstration dont des réservations actives ont des tables. */
  async function festivalReserve() {
    const res = await base.query<{ id: number }>(
      `SELECT z.festival_id AS id FROM zone_tarifaire z
               JOIN reservation_zone rz ON rz.zone_tarifaire_id = z.id
               JOIN v_reservation_statut v ON v.id = rz.reservation_id
              WHERE v.statut_effectif NOT IN ('annulee', 'sera_absent', 'considere_absent') AND rz.nb_tables > 0
              LIMIT 1`,
    );
    const id = res.rows[0]!.id;
    const detail = (await request(app).get(`/api/v1/festivals/${id}`).set('Cookie', admin))
      .body as {
      nom: string;
      lieu: string;
      dateDebut: string;
      dateFin: string;
      surfaceTotaleM2: number;
      tailleTableM2: number;
      prixRepas: string | null;
      zones: { capacite: number; tablesRestantes: number }[];
    };
    const tablesReservees = detail.zones.reduce((n, z) => n + z.capacite - z.tablesRestantes, 0);
    const { zones: _z, ...corps } = detail;
    const {
      id: _i,
      creeLe: _c,
      ...modifiable
    } = corps as typeof corps & { id: number; creeLe: string };
    return { id, modifiable, tablesReservees };
  }

  it('refuse une surface plus petite que l’espace déjà réservé (409)', async () => {
    const { id, modifiable, tablesReservees } = await festivalReserve();
    expect(tablesReservees).toBeGreaterThan(0);
    const minimum = Math.ceil(tablesReservees * modifiable.tailleTableM2);

    const trop = await request(app)
      .put(`/api/v1/festivals/${id}`)
      .set('Cookie', admin)
      .send({ ...modifiable, surfaceTotaleM2: minimum - 1 });
    expect(trop.status).toBe(409);
    expect(trop.body).toMatchObject({
      code: 'SURFACE_INSUFFISANTE',
      details: { surfaceMinimaleM2: minimum },
    });

    const juste = await request(app)
      .put(`/api/v1/festivals/${id}`)
      .set('Cookie', admin)
      .send({ ...modifiable, surfaceTotaleM2: minimum });
    expect(juste.status).toBe(200);
    await request(app).put(`/api/v1/festivals/${id}`).set('Cookie', admin).send(modifiable); // remise en état
  });

  it('refuse de changer la taille d’une table quand des réservations ont des tables (409)', async () => {
    const { id, modifiable } = await festivalReserve();
    const res = await request(app)
      .put(`/api/v1/festivals/${id}`)
      .set('Cookie', admin)
      .send({ ...modifiable, tailleTableM2: modifiable.tailleTableM2 + 1 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TAILLE_TABLE_VERROUILLEE');
    // La même taille, elle, est acceptée.
    expect(
      (await request(app).put(`/api/v1/festivals/${id}`).set('Cookie', admin).send(modifiable))
        .status,
    ).toBe(200);
  });

  it('garde son nom à un festival modifié sans changer de nom', async () => {
    const id = await festivalNeuf('Festival même nom');
    const res = await request(app)
      .put(`/api/v1/festivals/${id}`)
      .set('Cookie', admin)
      .send({ ...MODIFIE, nom: 'Festival même nom' });
    expect(res.status).toBe(200);
  });
});

describe('suppression d’un festival (DELETE /festivals/:id)', () => {
  async function creerFestival(nom: string): Promise<number> {
    const res = await request(app)
      .post('/api/v1/festivals')
      .set('Cookie', admin)
      .send({ ...NOUVEAU, nom });
    expect(res.status).toBe(201);
    return res.body.id as number;
  }

  const compter = async (table: 'zone_tarifaire' | 'zone_plan', festivalId: number) =>
    (
      await base.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ${table} WHERE festival_id = $1`,
        [festivalId],
      )
    ).rows[0]!.n;

  it('refuse un visiteur (401) et un commercial (403), sans rien supprimer', async () => {
    const id = await creerFestival('Festival à garder');
    const url = `/api/v1/festivals/${id}`;
    expect((await request(app).delete(url)).status).toBe(401);
    expect((await request(app).delete(url).set('Cookie', commercial)).status).toBe(403);
    expect((await request(app).get(url)).status).toBe(200);
  });

  it('supprime un festival sans réservation, avec ses zones tarifaires et ses zones du plan', async () => {
    const id = await creerFestival('Festival à supprimer');
    await base.query(
      `INSERT INTO zone_plan (festival_id, zone_tarifaire_id, nom, nb_tables)
       SELECT $1, id, 'Allée A', 10 FROM zone_tarifaire WHERE festival_id = $1 LIMIT 1`,
      [id],
    );
    expect(await compter('zone_plan', id)).toBe(1);

    const res = await request(app).delete(`/api/v1/festivals/${id}`).set('Cookie', admin);
    expect(res.status).toBe(204);
    expect((await request(app).get(`/api/v1/festivals/${id}`)).status).toBe(404);
    expect(await compter('zone_tarifaire', id)).toBe(0);
    expect(await compter('zone_plan', id)).toBe(0);
  });

  it('refuse un festival qui a un dossier de réservation, même « pas contacté » (409)', async () => {
    const id = await creerFestival('Festival avec un dossier');
    await base.query(
      `INSERT INTO reservation (festival_id, exposant_id, createur_id, statut)
       SELECT $1, (SELECT min(id) FROM structure WHERE est_exposant),
              (SELECT id FROM utilisateur WHERE login = 'admin'), 'pas_contacte'`,
      [id],
    );
    const res = await request(app).delete(`/api/v1/festivals/${id}`).set('Cookie', admin);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'FESTIVAL_RESERVE',
      details: { nbReservations: 1 },
    });
    expect((await request(app).get(`/api/v1/festivals/${id}`)).status).toBe(200);
    expect(await compter('zone_tarifaire', id)).toBe(2);
  });

  it('répond 404 pour un festival inconnu ou un identifiant invalide', async () => {
    const supprimer = (id: string) =>
      request(app).delete(`/api/v1/festivals/${id}`).set('Cookie', admin);
    expect((await supprimer('99999')).status).toBe(404);
    expect((await supprimer('abc')).status).toBe(404);
  });
});
