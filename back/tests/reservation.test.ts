/**
 * API des réservations (BF7, annexe G), sur un PostgreSQL en mémoire (PGlite)
 * avec les migrations et les données de démonstration.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';

const DB = new URL('../../db/', import.meta.url);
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
const cookies = {} as Record<Compte, string>;

let festival: number;
let hall: number;
let mezzanine: number;
let phare: number; // exposant sans dossier, créé pour les tests

async function idDe(sql: string, valeur: unknown): Promise<number> {
  return (await base.query<{ id: number }>(sql, [valeur])).rows[0]!.id;
}
const structure = (nom: string) => idDe('SELECT id FROM structure WHERE nom = $1', nom);

const creer = (corps: object, compte: Compte = 'commercial') =>
  request(app).post(URL_API).set('Cookie', cookies[compte]).send(corps);
const modifier = (id: number, corps: object, compte: Compte = 'commercial') =>
  request(app).put(`${URL_API}/${id}`).set('Cookie', cookies[compte]).send(corps);
const changerStatut = (id: number, statut: unknown, compte: Compte = 'commercial') =>
  request(app).patch(`${URL_API}/${id}/statut`).set('Cookie', cookies[compte]).send({ statut });
const lire = (chemin: string, compte: Compte = 'commercial') =>
  request(app).get(`${URL_API}${chemin}`).set('Cookie', cookies[compte]);

const CONTENU = {
  zones: [] as object[],
  reserveeLe: null as string | null,
  exposantSeDeplace: false,
  animationParAssociation: false,
  notes: null as string | null,
  listeJeuxDemandeeLe: null as string | null,
  listeJeuxObtenueLe: null as string | null,
  jeuxRecusLe: null as string | null,
  tablesOffertes: 0,
  remiseMontant: '0',
};

beforeAll(async () => {
  const migrations = new URL('migrations/', DB);
  for (const f of readdirSync(migrations).sort()) {
    await base.exec(readFileSync(new URL(f, migrations), 'utf8'));
  }
  await base.exec(readFileSync(new URL('seed/festivals-demo.sql', DB), 'utf8'));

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

  await base.exec("INSERT INTO structure (nom, est_exposant) VALUES ('Exposant Test', TRUE)");
  phare = await structure('Exposant Test');
  festival = await idDe('SELECT id FROM festival WHERE nom = $1', 'Festival du Jeu 2027');
  const zone = 'SELECT z.id FROM zone_tarifaire z WHERE z.nom = $1 ORDER BY z.id DESC LIMIT 1';
  hall = await idDe(zone, 'Grand hall'); // 120 tables à 120 €, -10 % jusqu'au 31/12/2026
  mezzanine = await idDe(zone, 'Mezzanine'); // 40 tables à 150 €, il en reste 3
});

beforeEach(async () => {
  await base.query('DELETE FROM reservation WHERE exposant_id = $1', [phare]);
});

afterAll(async () => {
  await base.close();
});

describe('droits', () => {
  it('refuse un visiteur (401)', async () => {
    expect((await request(app).get(`${URL_API}?festival=1`)).status).toBe(401);
    expect((await request(app).post(URL_API).send({})).status).toBe(401);
  });

  it.each(['membre', 'jeux', 'plan'] as const)(
    'refuse l’écriture : %s (403) ; lecture : voir reservation-publique.test.ts',
    async (compte) => {
      for (const reponse of [
        await creer({ festivalId: festival, exposantId: phare }, compte),
        await modifier(1, CONTENU, compte),
      ]) {
        expect(reponse.status).toBe(403);
        expect(Object.keys(reponse.body)).toEqual(['code', 'message']);
      }
    },
  );

  it('le trésorier lit mais n’écrit pas ; l’administrateur fait tout', async () => {
    expect((await lire(`?festival=${festival}`, 'tresorier')).status).toBe(200);
    expect((await lire('/1', 'tresorier')).status).toBe(200);
    const corps = { festivalId: festival, exposantId: phare };
    expect((await creer(corps, 'tresorier')).status).toBe(403);
    expect((await modifier(1, CONTENU, 'tresorier')).status).toBe(403);
    const res = await creer(corps, 'admin');
    expect(res.status).toBe(201);
    expect((await modifier(res.body.id, CONTENU, 'admin')).status).toBe(200);
  });
});

describe('POST /reservations', () => {
  it('ouvre un dossier vide au premier contact', async () => {
    const res = await creer({ festivalId: festival, exposantId: phare });
    expect(res.status).toBe(201);
    expect(res.headers['location']).toBe(`${URL_API}/${res.body.id}`);
    expect(res.body).toMatchObject({
      festivalId: festival,
      exposant: { id: phare, nom: 'Exposant Test' },
      statut: 'pas_contacte',
      facturable: true,
      zones: [],
      valideeLe: null,
      prix: { lignes: [], total: '0.00' },
    });
  });

  it('convertit les m² en tables (10 m² = 3 tables) et calcule le prix de précommande', async () => {
    const res = await creer({
      festivalId: festival,
      exposantId: phare,
      zones: [
        { zoneId: hall, surfaceM2: '10' },
        { zoneId: mezzanine, nbTables: 1 },
      ],
      reserveeLe: '2026-12-31',
      exposantSeDeplace: true,
      notes: '  Près de l’entrée  ',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      zones: [
        { zoneId: hall, nom: 'Grand hall', nbTables: 3, surfaceM2: '10.00' },
        { zoneId: mezzanine, nom: 'Mezzanine', nbTables: 1, surfaceM2: null },
      ],
      reserveeLe: '2026-12-31',
      exposantSeDeplace: true,
      notes: 'Près de l’entrée',
      prix: { tables: '474.00', total: '474.00' }, // 3 × 108 + 150
    });
    expect((await lire(`/${res.body.id}`)).body).toEqual(res.body);
  });

  it('refuse (409) un deuxième dossier et donne l’identifiant du premier', async () => {
    const { body } = await creer({ festivalId: festival, exposantId: phare });
    const res = await creer({ festivalId: festival, exposantId: phare });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'RESERVATION_EXISTANTE',
      details: { reservationId: body.id },
    });
  });

  it('refuse (409) au-delà des tables restantes, sans laisser de dossier vide', async () => {
    const res = await creer({
      festivalId: festival,
      exposantId: phare,
      zones: [{ zoneId: mezzanine, nbTables: 4 }],
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'CAPACITE_DEPASSEE',
      details: { zones: [{ id: mezzanine, tablesRestantes: 3 }] },
    });
    const total = 'SELECT count(*)::int AS id FROM reservation WHERE exposant_id = $1';
    expect(await idDe(total, phare)).toBe(0);
  });

  it('refuse un festival inconnu, un exposant inconnu ou une structure non exposante', async () => {
    await base.exec("INSERT INTO structure (nom, est_editeur) VALUES ('Éditeur seul', TRUE)");
    const editeur = await structure('Éditeur seul');
    for (const corps of [
      { festivalId: 99999, exposantId: phare },
      { festivalId: festival, exposantId: 99999 },
      { festivalId: festival, exposantId: editeur },
    ]) {
      const res = await creer(corps);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('DONNEES_INVALIDES');
    }
  });

  it.each([
    ['corps vide', undefined],
    ['zone en tables et en m²', { zones: [{ zoneId: 1, nbTables: 1, surfaceM2: '4' }] }],
    ['zone sans quantité', { zones: [{ zoneId: 1 }] }],
    ['zéro table', { zones: [{ zoneId: 1, nbTables: 0 }] }],
    ['surface nulle', { zones: [{ zoneId: 1, surfaceM2: '0.00' }] }],
    ['surface en nombre', { zones: [{ zoneId: 1, surfaceM2: 10 }] }],
    ['zones qui n’est pas une liste', { zones: 'toutes' }],
    [
      'zone citée deux fois',
      {
        zones: [
          { zoneId: 1, nbTables: 1 },
          { zoneId: 1, nbTables: 2 },
        ],
      },
    ],
    ['date impossible', { reserveeLe: '2026-02-31' }],
    ['déplacement non booléen', { exposantSeDeplace: 'oui' }],
    ['notes avec un caractère nul', { notes: 'a\u0000b' }],
    ['notes trop longues', { notes: 'x'.repeat(5001) }],
  ])('refuse (400) : %s', async (_cas, champs) => {
    const res = await creer(champs ? { festivalId: festival, exposantId: phare, ...champs } : {});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DONNEES_INVALIDES');
  });
});

describe('PUT /reservations/:id', () => {
  it('remplace le contenu ; une réservation validée le reste', async () => {
    const { body } = await creer({
      festivalId: festival,
      exposantId: phare,
      zones: [{ zoneId: hall, nbTables: 2 }],
    });
    await base.query('UPDATE reservation SET validee_le = now() WHERE id = $1', [body.id]);

    const res = await modifier(body.id, {
      ...CONTENU,
      zones: [{ zoneId: mezzanine, nbTables: 3 }],
      animationParAssociation: true,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      zones: [{ zoneId: mezzanine, nbTables: 3 }],
      animationParAssociation: true,
      prix: { total: '450.00' },
    });
    expect(res.body.valideeLe).not.toBeNull();
    expect(Date.parse(res.body.modifieeLe)).toBeGreaterThan(Date.parse(body.modifieeLe));
  });

  it('ne change rien si la place manque (409)', async () => {
    const { body } = await creer({ festivalId: festival, exposantId: phare, notes: 'avant' });
    const res = await modifier(body.id, {
      ...CONTENU,
      zones: [{ zoneId: mezzanine, nbTables: 4 }],
      notes: 'après',
    });
    expect(res.status).toBe(409);
    expect((await lire(`/${body.id}`)).body).toEqual(body);
  });

  it.each(['annulee', 'sera_absent'])(
    'réservation « %s » : reste modifiable même si ses tables ont été reprises',
    async (statut) => {
      const zones = [{ zoneId: mezzanine, nbTables: 3 }];
      const { body } = await creer({ festivalId: festival, exposantId: phare, zones });
      await base.query('UPDATE reservation SET statut = $1 WHERE id = $2', [statut, body.id]);
      const repreneur = await idDe(
        'INSERT INTO structure (nom, est_exposant) VALUES ($1, TRUE) RETURNING id',
        `Repreneur ${statut}`,
      );
      const reprise = await creer({ festivalId: festival, exposantId: repreneur, zones });
      expect(reprise.status).toBe(201);

      const res = await modifier(body.id, { ...CONTENU, zones, notes: 'malade' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ statut, notes: 'malade', zones });

      // Une zone inconnue reste refusée.
      const inconnue = await modifier(body.id, {
        ...CONTENU,
        zones: [{ zoneId: 99999, nbTables: 1 }],
      });
      expect(inconnue.status).toBe(400);
      await base.query('DELETE FROM reservation WHERE id = $1', [reprise.body.id]);
    },
  );

  it.each(Object.keys(CONTENU))('refuse (400) si « %s » manque', async (champ) => {
    const { body } = await creer({ festivalId: festival, exposantId: phare });
    const res = await modifier(body.id, { ...CONTENU, [champ]: undefined });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain(champ);
  });

  it('enregistre une remise, puis l’enlève', async () => {
    const { body } = await creer({ festivalId: festival, exposantId: phare });
    const contenu = {
      ...CONTENU,
      zones: [{ zoneId: hall, nbTables: 3 }],
      reserveeLe: '2026-12-01',
    };
    const offerte = await modifier(body.id, { ...contenu, tablesOffertes: 1 });
    expect(offerte.status).toBe(200);
    expect(offerte.body).toMatchObject({
      tablesOffertes: 1,
      prix: { tables: '360.00', remise: '120.00', total: '240.00' },
    });
    const montant = await modifier(body.id, { ...contenu, remiseMontant: '50' });
    expect(montant.body).toMatchObject({
      tablesOffertes: 0,
      remiseMontant: '50.00',
      prix: { remise: '50.00', total: '310.00' },
    });
    // Sans remise, le prix de précommande revient : 3 × 108.
    expect((await modifier(body.id, contenu)).body.prix.total).toBe('324.00');
  });

  it('accepte de changer les notes même si le prix de la zone a baissé sous la remise', async () => {
    const { body } = await creer({ festivalId: festival, exposantId: phare });
    const contenu = { ...CONTENU, zones: [{ zoneId: hall, nbTables: 1 }], remiseMontant: '100' };
    await modifier(body.id, contenu);
    await base.query('UPDATE zone_tarifaire SET prix_table = 50 WHERE id = $1', [hall]);
    const res = await modifier(body.id, { ...contenu, notes: 'appel' });
    await base.query('UPDATE zone_tarifaire SET prix_table = 120 WHERE id = $1', [hall]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ notes: 'appel', prix: { total: '0.00' } });
  });

  it.each([
    ['cumul', { tablesOffertes: 1, remiseMontant: '10' }],
    ['plus de tables offertes que réservées', { tablesOffertes: 4 }],
    ['montant plus grand que le prix', { remiseMontant: '360.01' }],
    ['tables offertes négatives', { tablesOffertes: -1 }],
    ['montant négatif', { remiseMontant: '-5' }],
    ['montant en nombre', { remiseMontant: 50 }],
  ])('refuse (400) une remise : %s, sans rien changer', async (_cas, remise) => {
    const { body } = await creer({ festivalId: festival, exposantId: phare });
    const zones = [{ zoneId: hall, nbTables: 3 }];
    expect((await modifier(body.id, { ...CONTENU, zones, ...remise })).status).toBe(400);
    expect((await lire(`/${body.id}`)).body).toEqual(body);
  });

  it('répond 404 pour une réservation inconnue', async () => {
    expect((await modifier(99999, CONTENU)).status).toBe(404);
    expect((await lire('/99999')).status).toBe(404);
    expect((await lire('/abc')).status).toBe(404);
  });

  it('l’association ne paie pas ses tables', async () => {
    const association = await structure('Association Festival de jeux');
    const liste = await lire(`?festival=${festival}`);
    const dossier = liste.body.elements.find(
      (r: { exposant: { id: number } }) => r.exposant.id === association,
    );
    expect(dossier).toMatchObject({
      facturable: false,
      zones: [{ nbTables: 6 }],
      prix: { total: '0.00' },
    });
    // Un nouveau dossier de l'association est non facturable, quoi que dise la requête.
    await base.exec(`INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2)
                     VALUES ('Vide', 'Ici', CURRENT_DATE + 9, CURRENT_DATE + 9, 100, 4)`);
    const vide = await idDe('SELECT id FROM festival WHERE nom = $1', 'Vide');
    const res = await creer({ festivalId: vide, exposantId: association, facturable: true });
    expect(res.body.facturable).toBe(false);
    const autre = await creer({ festivalId: vide, exposantId: phare, facturable: false });
    expect(autre.body.facturable).toBe(true);
  });
});

describe('suivi de la liste des jeux (BF18)', () => {
  it('enregistre, relit et efface les trois dates', async () => {
    const { body } = await creer({ festivalId: festival, exposantId: phare });
    const vides = { listeJeuxDemandeeLe: null, listeJeuxObtenueLe: null, jeuxRecusLe: null };
    expect(body).toMatchObject(vides);

    const dates = {
      listeJeuxDemandeeLe: '2027-01-05',
      listeJeuxObtenueLe: '2027-01-20',
      jeuxRecusLe: '2027-03-01',
    };
    expect((await modifier(body.id, { ...CONTENU, ...dates })).body).toMatchObject(dates);
    expect((await lire(`/${body.id}`)).body).toMatchObject(dates);
    expect((await modifier(body.id, CONTENU)).body).toMatchObject(vides);
  });

  it('accepte une date dès la création et refuse (400) une date impossible', async () => {
    const corps = { festivalId: festival, exposantId: phare };
    expect((await creer({ ...corps, jeuxRecusLe: '2027-02-30' })).status).toBe(400);
    const res = await creer({ ...corps, listeJeuxDemandeeLe: '2027-01-05' });
    expect(res.body.listeJeuxDemandeeLe).toBe('2027-01-05');
  });
});

describe('PATCH /reservations/:id/statut', () => {
  const ouvrir = async (zones: object[] = []): Promise<number> =>
    (await creer({ festivalId: festival, exposantId: phare, zones })).body.id;

  it.each(['contacte', 'discussion', 'sera_absent', 'considere_absent', 'present'])(
    'passe à « %s » et date le changement',
    async (statut) => {
      const id = await ouvrir();
      expect((await lire(`/${id}`)).body.statutModifieLe).toBeNull();
      const res = await changerStatut(id, statut);
      expect(res.status).toBe(200);
      expect(res.body.statut).toBe(statut);
      expect(Date.parse(res.body.statutModifieLe)).not.toBeNaN();
      expect((await lire(`/${id}`)).body).toEqual(res.body);
    },
  );

  it('garde la date si le statut est le même ou si le dossier est modifié', async () => {
    const id = await ouvrir();
    const { statutModifieLe } = (await changerStatut(id, 'contacte')).body;
    expect((await changerStatut(id, 'contacte')).body.statutModifieLe).toBe(statutModifieLe);
    const modifiee = await modifier(id, { ...CONTENU, notes: 'rappeler' });
    expect(modifiee.body).toMatchObject({ statut: 'contacte', statutModifieLe });
    const suivant = (await changerStatut(id, 'discussion')).body.statutModifieLe;
    expect(Date.parse(suivant)).toBeGreaterThan(Date.parse(statutModifieLe));
  });

  it.each([undefined, null, '', 'facture', 'paye', 'PRESENT', 3, ['present'], 'annulee'])(
    'refuse (400) le statut %j',
    async (statut) => {
      const id = await ouvrir();
      const res = await changerStatut(id, statut);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('DONNEES_INVALIDES');
      expect((await lire(`/${id}`)).body.statut).toBe('pas_contacte');
    },
  );

  it('réservé au commercial et à l’administrateur ; 404 si la réservation est inconnue', async () => {
    const id = await ouvrir();
    for (const compte of ['membre', 'jeux', 'plan', 'tresorier'] as const) {
      expect((await changerStatut(id, 'present', compte)).status).toBe(403);
    }
    expect((await changerStatut(id, 'present', 'admin')).status).toBe(200);
    expect((await changerStatut(99999, 'present')).status).toBe(404);
  });

  it('un absent libère ses tables ; il ne revient (409) que si elles sont encore libres', async () => {
    const zones = [{ zoneId: mezzanine, nbTables: 3 }]; // les 3 dernières
    const id = await ouvrir(zones);
    const absent = (await changerStatut(id, 'sera_absent')).body;

    const repreneur = await idDe(
      'INSERT INTO structure (nom, est_exposant) VALUES ($1, TRUE) RETURNING id',
      'Repreneur statut',
    );
    const reprise = await creer({ festivalId: festival, exposantId: repreneur, zones });
    expect(reprise.status).toBe(201);

    const refus = await changerStatut(id, 'present');
    expect(refus.status).toBe(409);
    expect(refus.body).toMatchObject({
      code: 'CAPACITE_DEPASSEE',
      details: { zones: [{ id: mezzanine, tablesDemandees: 3, tablesRestantes: 0 }] },
    });
    expect((await lire(`/${id}`)).body).toEqual(absent);
    // D'une absence à l'autre, aucune table n'est reprise : pas de contrôle.
    expect((await changerStatut(id, 'considere_absent')).status).toBe(200);

    await base.query('DELETE FROM reservation WHERE id = $1', [reprise.body.id]);
    const retour = await changerStatut(id, 'present');
    expect(retour.status).toBe(200);
    expect(retour.body).toMatchObject({ statut: 'present', zones });
  });
});

describe('GET /reservations', () => {
  const noms = (corps: { elements: { exposant: { nom: string } }[] }) =>
    corps.elements.map((r) => r.exposant.nom);

  it('liste les dossiers du festival, triés et paginés', async () => {
    const res = await lire(`?festival=${festival}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(7);
    expect(res.body.elements).toHaveLength(7);
    const inverse = await lire(`?festival=${festival}&ordre=desc`);
    expect(noms(inverse.body)).toEqual(noms(res.body).reverse());

    const page = await lire(`?festival=${festival}&taille=2&page=2`);
    expect(page.body.total).toBe(7);
    expect(noms(page.body)).toEqual(noms(res.body).slice(2, 4));
  });

  it('donne à chaque dossier ses propres zones et son prix', async () => {
    const res = await lire(`?festival=${festival}&tri=statut`);
    const ludikraft = res.body.elements.find(
      (r: { exposant: { nom: string } }) => r.exposant.nom === 'Ludikraft',
    );
    expect(ludikraft).toMatchObject({
      statut: 'discussion',
      zones: [
        { nom: 'Grand hall', nbTables: 20, surfaceM2: null },
        { nom: 'Mezzanine', nbTables: 3, surfaceM2: '10.00' },
      ],
      prix: { total: '2850.00' }, // 20 × 120 + 3 × 150
    });
  });

  it('lit le statut calculé : « considéré absent » une fois le festival commencé (ADR-009)', async () => {
    await base.exec(`INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2)
                     VALUES ('Commencé', 'Ici', CURRENT_DATE, CURRENT_DATE, 100, 4)`);
    const commence = await idDe('SELECT id FROM festival WHERE nom = $1', 'Commencé');
    await creer({ festivalId: commence, exposantId: phare });
    expect((await lire(`?festival=${commence}`)).body.elements[0].statut).toBe('considere_absent');
  });

  it.each([
    '',
    '?festival=abc',
    '?festival=1&tri=prix',
    '?festival=1&ordre=haut',
    '?festival=1&page=0',
  ])('refuse des paramètres invalides (%s)', async (requete) => {
    expect((await lire(requete)).status).toBe(400);
  });
});
