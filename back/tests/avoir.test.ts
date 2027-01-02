/**
 * Annulation d'une facture par un avoir et reste à payer (#87, ADR-014), sur un PostgreSQL en mémoire
 * (PGlite). Les créations simultanées sont testées à part : facture-concurrence.test.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Executeur } from '../src/db/pool.js';
import type { Transactionneur } from '../src/db/transaction.js';
import { creerFactureDepot } from '../src/depots/facture.depot.js';
import { creerFactureService } from '../src/services/facture.service.js';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const base = new PGlite();
const db = base as unknown as Executeur;
const transaction: Transactionneur = (travail) =>
  base.transaction((tx) => travail(tx as unknown as Executeur));
const service = creerFactureService(creerFactureDepot(db), transaction);

const TRESORIER = 1;
const LUNE = 1; // réservation de 3 tables à 100,10 €
const PHARE = 2; // réservation de 1 table

const payer = (factureId: number, montant: number, statut = 'encaisse') =>
  base.query(
    `INSERT INTO paiement (facture_id, montant, moyen, date_emission, statut, enregistre_par)
     VALUES ($1, $2, 'cheque', CURRENT_DATE, $3, 1)`,
    [factureId, montant, statut],
  );

const reste = async (reservationId: number) => (await service.lister(reservationId)).resteAPayer;

async function numeros(): Promise<string[]> {
  const res = await base.query<{ numero: string }>('SELECT numero FROM facture ORDER BY id');
  return res.rows.map((l) => l.numero);
}

beforeAll(async () => {
  for (const f of readdirSync(MIGRATIONS).sort()) {
    await base.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  }
});

beforeEach(async () => {
  await base.exec(`
    TRUNCATE festival, structure, utilisateur RESTART IDENTITY CASCADE;
    UPDATE compteur_piece SET dernier_numero = 0;
    INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier) VALUES ('t', 'x', 1, TRUE);
    INSERT INTO structure (nom, adresse, est_exposant) VALUES ('Lune', '1 rue du Jeu', TRUE), ('Phare', NULL, TRUE);
    INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
    VALUES ('A', 'Ici', CURRENT_DATE + 30, CURRENT_DATE + 31, 400);
    INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table) VALUES (1, 'Hall', 60, 100.10);
    INSERT INTO reservation (festival_id, exposant_id, createur_id, statut)
    VALUES (1, 1, 1, 'present'), (1, 2, 1, 'present');
    INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables) VALUES (1, 1, 3), (2, 1, 1);
  `);
});

afterAll(async () => {
  await base.close();
});

describe('annulation par un avoir', () => {
  it('crée un avoir de montant opposé, lié à la facture, qui garde son contenu', async () => {
    const facture = await service.creer(LUNE, TRESORIER);
    const { facture: annulee, avoir } = await service.annuler(facture.id, TRESORIER);

    expect(annulee).toEqual({ ...facture, statut: 'annulee', annuleeLe: expect.any(Date) });
    expect(avoir).toMatchObject({
      type: 'avoir',
      numero: 'A-000002',
      reservationId: LUNE,
      avoirDeId: facture.id,
      exposant: facture.exposant,
      lignes: [
        {
          libelle: 'Hall - 3 tables',
          quantite: '3.00',
          prixUnitaire: '-100.10',
          montant: '-300.30',
        },
      ],
      montantTotal: '-300.30',
      statut: 'emise',
    });
  });

  it('recopie la facture, pas la réservation modifiée entre-temps', async () => {
    const facture = await service.creer(LUNE, TRESORIER);
    await base.exec(
      `UPDATE reservation_zone SET nb_tables = 9; UPDATE structure SET nom = 'Autre'`,
    );
    const { avoir } = await service.annuler(facture.id, TRESORIER);
    expect(avoir).toMatchObject({ exposant: { nom: 'Lune' }, montantTotal: '-300.30' });
  });

  it('passe « à rembourser » si un paiement a été encaissé, pas si le chèque a été refusé', async () => {
    const payee = await service.creer(LUNE, TRESORIER);
    await payer(payee.id, 50);
    expect((await service.annuler(payee.id, TRESORIER)).facture.statut).toBe('a_rembourser');

    const refusee = await service.creer(PHARE, TRESORIER);
    await payer(refusee.id, 50, 'refuse');
    expect((await service.annuler(refusee.id, TRESORIER)).facture.statut).toBe('annulee');
  });

  it('refuse (409) une seconde annulation, et l’annulation d’un avoir, sans prendre de numéro', async () => {
    const facture = await service.creer(LUNE, TRESORIER);
    const { avoir } = await service.annuler(facture.id, TRESORIER);
    await expect(service.annuler(facture.id, TRESORIER)).rejects.toMatchObject({
      statut: 409,
      code: 'FACTURE_DEJA_ANNULEE',
    });
    await expect(service.annuler(avoir.id, TRESORIER)).rejects.toMatchObject({
      statut: 409,
      code: 'AVOIR_NON_ANNULABLE',
    });
    expect(await numeros()).toEqual(['F-000001', 'A-000002']);
  });

  it('répond 404 pour une facture inconnue', async () => {
    await expect(service.annuler(999, TRESORIER)).rejects.toMatchObject({ statut: 404 });
  });

  it('permet ensuite une nouvelle facture, qui indique celle qu’elle remplace', async () => {
    const premiere = await service.creer(LUNE, TRESORIER);
    expect(premiere.remplaceId).toBeNull();
    await service.annuler(premiere.id, TRESORIER);
    await base.exec('UPDATE reservation_zone SET nb_tables = 2 WHERE reservation_id = 1');

    const seconde = await service.creer(LUNE, TRESORIER);
    expect(seconde).toMatchObject({
      numero: 'F-000003',
      remplaceId: premiere.id,
      montantTotal: '200.20',
    });
    await service.annuler(seconde.id, TRESORIER);
    expect((await service.creer(LUNE, TRESORIER)).remplaceId).toBe(seconde.id);
  });
});

describe('remboursement', () => {
  it('passe de « à rembourser » à « remboursée », avec la date, sans créer de pièce', async () => {
    const { id } = await service.creer(LUNE, TRESORIER);
    await payer(id, 50);
    const { facture } = await service.annuler(id, TRESORIER);
    expect(facture.rembourseeLe).toBeNull();

    expect(await service.rembourser(id)).toEqual({
      ...facture,
      statut: 'remboursee',
      rembourseeLe: expect.any(Date),
    });
    expect(await numeros()).toEqual(['F-000001', 'A-000002']);
  });

  it('refuse (409) une facture émise, annulée sans paiement ou déjà remboursée, et un avoir', async () => {
    const refus = { statut: 409, code: 'RIEN_A_REMBOURSER' };
    const payee = await service.creer(LUNE, TRESORIER);
    await payer(payee.id, 50);
    await expect(service.rembourser(payee.id)).rejects.toMatchObject(refus); // pas annulée
    const { avoir } = await service.annuler(payee.id, TRESORIER);
    await expect(service.rembourser(avoir.id)).rejects.toMatchObject(refus);
    const { rembourseeLe } = await service.rembourser(payee.id);
    await expect(service.rembourser(payee.id)).rejects.toMatchObject(refus);
    expect((await service.lister(LUNE)).elements[0]!.rembourseeLe).toEqual(rembourseeLe);

    const impayee = await service.creer(PHARE, TRESORIER);
    await service.annuler(impayee.id, TRESORIER);
    await expect(service.rembourser(impayee.id)).rejects.toMatchObject(refus);
  });

  it('répond 404 pour une facture inconnue', async () => {
    await expect(service.rembourser(999)).rejects.toMatchObject({ statut: 404 });
  });
});

describe('numérotation continue', () => {
  it('ne laisse pas de trou quand la création d’une facture ou d’un avoir échoue après la prise du numéro', async () => {
    const facture = await service.creer(LUNE, TRESORIER);

    // Compte inexistant : l'écriture échoue sur la clé étrangère, une fois le numéro pris.
    await expect(service.creer(PHARE, 999)).rejects.toThrow();
    await expect(service.annuler(facture.id, 999)).rejects.toThrow();
    expect((await service.lister(LUNE)).elements[0]!.statut).toBe('emise');

    await service.creer(PHARE, TRESORIER);
    await service.annuler(facture.id, TRESORIER);
    expect(await numeros()).toEqual(['F-000001', 'F-000002', 'A-000003']);
  });
});

describe('reste à payer', () => {
  it('compte les factures, les avoirs et les paiements encaissés de la réservation', async () => {
    expect(await reste(LUNE)).toBe('0.00');
    const facture = await service.creer(LUNE, TRESORIER);
    await service.creer(PHARE, TRESORIER); // autre réservation : sans effet
    expect(await reste(LUNE)).toBe('300.30');

    await payer(facture.id, 100);
    await payer(facture.id, 200.3, 'refuse');
    expect(await reste(LUNE)).toBe('200.30');

    await service.annuler(facture.id, TRESORIER);
    expect(await reste(LUNE)).toBe('-100.00'); // à rembourser

    await service.creer(LUNE, TRESORIER);
    expect(await reste(LUNE)).toBe('200.30');
  });

  it('revient à zéro une fois l’argent rendu, et la facture suivante est due en entier', async () => {
    const { id } = await service.creer(LUNE, TRESORIER);
    await payer(id, 100);
    await service.annuler(id, TRESORIER);
    await service.rembourser(id);
    expect(await reste(LUNE)).toBe('0.00');
    await service.creer(LUNE, TRESORIER);
    expect(await reste(LUNE)).toBe('300.30');
  });
});
