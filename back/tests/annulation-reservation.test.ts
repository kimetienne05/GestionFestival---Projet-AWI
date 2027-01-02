/**
 * Annulation d'une réservation et de ses factures (#83, ADR-003, ADR-014) et étiquette « à rembourser »,
 * sur un PostgreSQL en mémoire (PGlite). Accès simultanés : facture-concurrence.test.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';
import type { Transactionneur } from '../src/db/transaction.js';
import { creerAnnulationReservationService } from '../src/services/annulation-reservation.service.js';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const MOT_DE_PASSE = 'mot-de-passe-de-test';

const base = new PGlite();
const transaction: Transactionneur = (travail) =>
  base.transaction((tx) => travail(tx as unknown as Executeur));
const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: 'x'.repeat(32),
  cookieSecurise: false,
  transaction,
});

const COMPTES = { membre: 1, jeux: 2, plan: 3, commercial: 4, admin: 5, tresorier: 1 } as const;
type Compte = keyof typeof COMPTES;
const cookies = {} as Record<Compte, string>;

// Trois réservations validées du festival 1, dans une zone de 6 tables pleine.
const ALPHA = 1;
const ZOE = 3;

const appeler = (methode: 'get' | 'post' | 'patch', chemin: string, compte: Compte) =>
  request(app)[methode](`/api/v1${chemin}`).set('Cookie', cookies[compte]);
const annuler = (id: number, compte: Compte = 'commercial') =>
  appeler('patch', `/reservations/${id}/annulation`, compte);
const lire = async (id: number) => (await appeler('get', `/reservations/${id}`, 'commercial')).body;
const facturer = async (id: number): Promise<number> =>
  (await appeler('post', `/reservations/${id}/factures`, 'tresorier')).body.id;
const payer = (factureId: number) =>
  base.query(
    `INSERT INTO paiement (facture_id, montant, moyen, date_emission, enregistre_par)
     VALUES ($1, 50, 'virement', CURRENT_DATE, 1)`,
    [factureId],
  );
const exposants = async (compte: Compte, suite = '') =>
  (await appeler('get', `/reservations?festival=1${suite}`, compte)).body.elements.map(
    (r: { exposant: { nom: string } }) => r.exposant.nom,
  );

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

// TRUNCATE ne passe pas par les déclencheurs d'immuabilité : réservé aux tests.
beforeEach(async () => {
  await base.exec(`
    TRUNCATE festival, structure RESTART IDENTITY CASCADE;
    UPDATE compteur_piece SET dernier_numero = 0;
    INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2)
    VALUES ('A', 'Ici', CURRENT_DATE + 30, CURRENT_DATE + 31, 400, 4);
    INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table) VALUES (1, 'Hall', 6, 100);
    INSERT INTO structure (nom, est_exposant) VALUES ('Alpha', TRUE), ('Milieu', TRUE), ('Zoé', TRUE);
    INSERT INTO reservation (festival_id, exposant_id, createur_id, statut, validee_le)
    SELECT 1, id, 1, 'present', now() FROM structure ORDER BY id;
    INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables)
    SELECT id, 1, 2 FROM reservation;
  `);
});

afterAll(async () => {
  await base.close();
});

describe('PATCH /reservations/:id/annulation', () => {
  it('sans facture : annulation simple et datée, les tables redeviennent libres', async () => {
    const res = await annuler(ALPHA);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      reservation: { id: ALPHA, statut: 'annulee', aRembourser: false, zones: [{ nbTables: 2 }] },
      annulations: [],
    });
    expect(Date.parse(res.body.reservation.statutModifieLe)).not.toBeNaN();
    const zones = await appeler('get', '/festivals/1/zones-tarifaires', 'commercial');
    expect(zones.body[0].tablesRestantes).toBe(2);
  });

  it('facture non payée : annulée par un avoir au nom du commercial, rien à rembourser', async () => {
    const factureId = await facturer(ALPHA);
    const { body } = await annuler(ALPHA);
    expect(body.reservation).toMatchObject({ statut: 'annulee', aRembourser: false });
    expect(body.annulations).toMatchObject([
      {
        facture: { id: factureId, statut: 'annulee', montantTotal: '200.00' },
        avoir: { numero: 'A-000002', avoirDeId: factureId, montantTotal: '-200.00' },
      },
    ]);
    const auteur = await base.query<{ login: string }>(
      `SELECT u.login FROM facture f JOIN utilisateur u ON u.id = f.creee_par WHERE f.type = 'avoir'`,
    );
    expect(auteur.rows).toEqual([{ login: 'commercial' }]);
  });

  it('facture payée : « à rembourser », jusqu’au remboursement par le trésorier', async () => {
    const factureId = await facturer(ALPHA);
    await payer(factureId);
    const { body } = await annuler(ALPHA);
    expect(body.annulations[0].facture.statut).toBe('a_rembourser');
    expect(body.reservation.aRembourser).toBe(true);

    const remboursement = `/factures/${factureId}/remboursement`;
    expect((await appeler('patch', remboursement, 'commercial')).status).toBe(403);
    expect((await appeler('patch', remboursement, 'tresorier')).status).toBe(200);
    expect((await lire(ALPHA)).aRembourser).toBe(false);
  });

  it('une facture déjà annulée par le trésorier ne reçoit pas de second avoir', async () => {
    const factureId = await facturer(ALPHA);
    await appeler('patch', `/factures/${factureId}/annulation`, 'tresorier');
    expect((await annuler(ALPHA)).body.annulations).toEqual([]);
  });

  it('refuse (409) une deuxième annulation ; 404 si la réservation est inconnue', async () => {
    await annuler(ALPHA);
    const res = await annuler(ALPHA);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RESERVATION_DEJA_ANNULEE');
    expect((await annuler(99999)).status).toBe(404);
  });

  it('réservé au commercial et à l’administrateur', async () => {
    for (const compte of ['membre', 'jeux', 'plan', 'tresorier'] as const) {
      expect((await annuler(ALPHA, compte)).status).toBe(403);
    }
    expect((await lire(ALPHA)).statut).toBe('present');
    expect((await annuler(ALPHA, 'admin')).status).toBe(200);
  });

  it('n’annule rien si l’avoir ne peut pas être créé (transaction)', async () => {
    await facturer(ALPHA);
    const service = creerAnnulationReservationService(transaction);
    await expect(service.annuler(ALPHA, 99999)).rejects.toThrow(); // compte inexistant
    expect((await lire(ALPHA)).statut).toBe('present');
    const factures = await appeler('get', `/reservations/${ALPHA}/factures`, 'commercial');
    expect(factures.body).toMatchObject({ total: 1, elements: [{ statut: 'emise' }] });
  });
});

describe('étiquette « à rembourser »', () => {
  beforeEach(async () => {
    await payer(await facturer(ZOE));
    await annuler(ZOE);
  });

  it.each(['commercial', 'admin', 'tresorier'] as const)(
    '%s : ces dossiers sont en tête, quel que soit le tri',
    async (compte) => {
      expect(await exposants(compte)).toEqual(['Zoé', 'Alpha', 'Milieu']);
      expect(await exposants(compte, '&ordre=desc')).toEqual(['Zoé', 'Milieu', 'Alpha']);
      expect((await exposants(compte, '&tri=statut&ordre=desc'))[0]).toBe('Zoé');
      expect(await exposants(compte, '&taille=1')).toEqual(['Zoé']);
    },
  );

  it('les autres rôles ne la voient ni dans les champs, ni dans l’ordre', async () => {
    // La réservation redevient active : elle est de nouveau publique, mais reste à rembourser.
    await base.query(`UPDATE reservation SET statut = 'present' WHERE id = $1`, [ZOE]);
    expect((await lire(ZOE)).aRembourser).toBe(true);
    expect(await exposants('plan')).toEqual(['Alpha', 'Milieu', 'Zoé']);
    expect((await appeler('get', `/reservations/${ZOE}`, 'plan')).body).not.toHaveProperty(
      'aRembourser',
    );
  });
});
