/**
 * Contrôle de capacité d'une réservation (ADR-008), sur un PostgreSQL en mémoire (PGlite).
 * Les accès simultanés sont testés à part, sur un vrai serveur : reservation-concurrence.test.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Executeur } from '../src/db/pool.js';
import type { Transactionneur } from '../src/db/transaction.js';
import { creerReservationDepot } from '../src/depots/reservation.depot.js';
import { ErreurMetier } from '../src/erreurs.js';
import { creerReservationService, verifierCapacite } from '../src/services/reservation.service.js';
import type { ZoneSaisie } from '../src/types/reservation.types.js';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const base = new PGlite();
const transaction: Transactionneur = (travail) =>
  base.transaction((tx) => travail(tx as unknown as Executeur));
const service = creerReservationService(
  creerReservationDepot(base as unknown as Executeur),
  transaction,
);

/** Remplace seulement les tables d'une réservation. */
const modifierZones = (id: number, zones: ZoneSaisie[]) =>
  service.modifier(id, {
    zones,
    reserveeLe: null,
    exposantSeDeplace: false,
    animationParAssociation: false,
    notes: null,
    listeJeuxDemandeeLe: null,
    listeJeuxObtenueLe: null,
    jeuxRecusLe: null,
    tablesOffertes: 0,
    remiseMontant: '0',
  });

// Festival 1 : 402 m² / 4 = 100 tables au plus. Hall (1) : 60 ; Mezzanine (2) : 60. Festival 2 : zone 3.
const HALL = 1;
const MEZZANINE = 2;
const ZONE_AUTRE_FESTIVAL = 3;
const [LUNE, PHARE] = [1, 2];

const demande = (zoneId: number, nbTables: number) => ({ zoneId, nbTables });

async function tables(reservationId: number): Promise<Record<number, number>> {
  const res = await base.query<{ zone: number; nb: number }>(
    `SELECT zone_tarifaire_id AS zone, nb_tables AS nb FROM reservation_zone WHERE reservation_id = $1`,
    [reservationId],
  );
  return Object.fromEntries(res.rows.map((l) => [l.zone, l.nb]));
}

/** Erreur levée par une promesse qui doit échouer. */
async function erreurDe(promesse: Promise<unknown>): Promise<ErreurMetier> {
  const erreur = await promesse.then(
    () => null,
    (e: unknown) => e,
  );
  expect(erreur).toBeInstanceOf(ErreurMetier);
  return erreur as ErreurMetier;
}

beforeAll(async () => {
  for (const f of readdirSync(MIGRATIONS).sort()) {
    await base.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  }
});

beforeEach(async () => {
  await base.exec(`
    TRUNCATE festival, structure, utilisateur RESTART IDENTITY CASCADE;
    INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('claire', 'x', 4);
    INSERT INTO structure (nom, est_exposant) VALUES ('Lune', TRUE), ('Phare', TRUE);
    INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2)
    VALUES ('A', 'Ici', CURRENT_DATE + 30, CURRENT_DATE + 31, 402, 4),
           ('B', 'Ici', CURRENT_DATE + 60, CURRENT_DATE + 61, 400, 4);
    INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table)
    VALUES (1, 'Hall', 60, 100), (1, 'Mezzanine', 60, 100), (2, 'Salle', 50, 100);
    INSERT INTO reservation (festival_id, exposant_id, createur_id, statut)
    VALUES (1, 1, 1, 'present'), (1, 2, 1, 'discussion');
  `);
});

afterAll(async () => {
  await base.close();
});

describe('contrôle de capacité', () => {
  it('accepte exactement les dernières tables d’une zone', async () => {
    await modifierZones(LUNE, [demande(HALL, 58)]);
    await modifierZones(PHARE, [demande(HALL, 2)]);
    expect(await tables(PHARE)).toEqual({ [HALL]: 2 });
  });

  it('refuse (409) une table de trop, donne les tables restantes et ne change rien', async () => {
    await modifierZones(LUNE, [demande(HALL, 58)]);
    await modifierZones(PHARE, [demande(MEZZANINE, 5)]);

    const erreur = await erreurDe(modifierZones(PHARE, [demande(HALL, 3)]));
    expect(erreur).toMatchObject({
      statut: 409,
      code: 'CAPACITE_DEPASSEE',
      message: 'Plus assez de tables : Hall (reste 2)',
      details: {
        zones: [{ id: HALL, nom: 'Hall', tablesDemandees: 3, tablesRestantes: 2 }],
        festival: null,
      },
    });
    expect(await tables(PHARE)).toEqual({ [MEZZANINE]: 5 });
  });

  it('signale toutes les zones trop pleines, et l’espace total du festival', async () => {
    const erreur = await erreurDe(modifierZones(LUNE, [demande(MEZZANINE, 70), demande(HALL, 61)]));
    expect(erreur.details).toEqual({
      zones: [
        { id: HALL, nom: 'Hall', tablesDemandees: 61, tablesRestantes: 60 },
        { id: MEZZANINE, nom: 'Mezzanine', tablesDemandees: 70, tablesRestantes: 60 },
      ],
      festival: { tablesDemandees: 131, tablesRestantes: 100 },
    });
  });

  it('refuse au-delà de l’espace du festival, arrondi en dessous (402 m² / 4 = 100 tables)', async () => {
    await modifierZones(LUNE, [demande(HALL, 60)]);
    const erreur = await erreurDe(modifierZones(PHARE, [demande(MEZZANINE, 41)]));
    expect(erreur.details).toEqual({
      zones: [],
      festival: { tablesDemandees: 41, tablesRestantes: 40 },
    });
    await modifierZones(PHARE, [demande(MEZZANINE, 40)]);
  });

  it('ne compte pas deux fois les tables de la réservation modifiée', async () => {
    await modifierZones(LUNE, [demande(HALL, 59)]);
    await modifierZones(LUNE, [demande(HALL, 60)]);
    expect(await tables(LUNE)).toEqual({ [HALL]: 60 });
  });

  it.each(['annulee', 'sera_absent'])(
    'libère les tables d’une réservation « %s »',
    async (statut) => {
      await modifierZones(LUNE, [demande(HALL, 60)]);
      await base.query('UPDATE reservation SET statut = $1 WHERE id = $2', [statut, LUNE]);
      await modifierZones(PHARE, [demande(HALL, 60)]);
      // Le dossier reste modifiable : il n'occupe plus de tables.
      await modifierZones(LUNE, [demande(HALL, 60)]);
      // Ses anciennes tables ne lui donnent plus de priorité : le réactiver serait refusé.
      const reactivation = transaction((c) =>
        verifierCapacite(c, 1, LUNE, [{ ...demande(HALL, 60), surfaceM2: null }]),
      );
      expect((await erreurDe(reactivation)).statut).toBe(409);
    },
  );

  it('festival déjà trop plein : accepte de rendre des tables, refuse d’en ajouter', async () => {
    await modifierZones(LUNE, [demande(HALL, 10)]);
    await modifierZones(PHARE, [demande(HALL, 20)]);
    await base.exec(`
      UPDATE zone_tarifaire SET capacite = 5 WHERE id = ${HALL};
      UPDATE festival SET surface_totale_m2 = 20 WHERE id = 1;
    `);
    await modifierZones(LUNE, [demande(HALL, 8)]);
    expect(await tables(LUNE)).toEqual({ [HALL]: 8 });
    const erreur = await erreurDe(modifierZones(LUNE, [demande(HALL, 9)]));
    expect(erreur.details).toMatchObject({
      zones: [{ tablesRestantes: 0 }],
      festival: { tablesRestantes: 0 },
    });
  });

  it('retire toutes les tables avec une liste vide', async () => {
    await modifierZones(LUNE, [demande(HALL, 10)]);
    await modifierZones(LUNE, []);
    expect(await tables(LUNE)).toEqual({});
  });

  it('refuse (400) une zone inconnue ou d’un autre festival', async () => {
    for (const zone of [ZONE_AUTRE_FESTIVAL, 999]) {
      const erreur = await erreurDe(modifierZones(LUNE, [demande(zone, 1)]));
      expect(erreur).toMatchObject({ statut: 400, code: 'DONNEES_INVALIDES' });
    }
  });

  it('répond 404 pour une réservation ou un festival inconnu', async () => {
    expect((await erreurDe(modifierZones(999, []))).statut).toBe(404);
    expect((await erreurDe(transaction((c) => verifierCapacite(c, 999, null, [])))).statut).toBe(
      404,
    );
  });

  it('contrôle aussi une réservation pas encore créée', async () => {
    await modifierZones(LUNE, [demande(HALL, 60)]);
    const verifier = (nb: number) =>
      transaction((c) =>
        verifierCapacite(c, 1, null, [{ ...demande(MEZZANINE, nb), surfaceM2: null }]),
      );
    await expect(verifier(40)).resolves.toBeUndefined();
    expect((await erreurDe(verifier(41))).code).toBe('CAPACITE_DEPASSEE');
  });
});
