/**
 * Factures immuables, garanties par la base elle-même (#51, ADR-003, ADR-007).
 * Toutes les migrations sont appliquées sur un PostgreSQL en mémoire (PGlite).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);
const base = new PGlite();

const LIGNE = `INSERT INTO facture_ligne (facture_id, libelle, quantite, prix_unitaire, montant)
               VALUES (1, 'Premium - 3 tables', 3, 120, 360)`;

/** Contenu complet de la facture 1 et de ses lignes. */
async function contenu() {
  const facture = await base.query('SELECT * FROM facture WHERE id = 1');
  const lignes = await base.query('SELECT * FROM facture_ligne WHERE facture_id = 1 ORDER BY id');
  return { facture: facture.rows, lignes: lignes.rows };
}

beforeAll(async () => {
  for (const f of readdirSync(MIGRATIONS).sort()) {
    await base.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  }
});

// Une facture émise avec sa ligne, dans une seule transaction, comme le fait l'API.
beforeEach(async () => {
  await base.exec(`
    TRUNCATE festival, structure, utilisateur RESTART IDENTITY CASCADE;
    INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
    VALUES ('Festival 2027', 'Montpellier', '2027-03-12', '2027-03-14', 4000);
    INSERT INTO structure (nom, est_exposant) VALUES ('Editeur X', TRUE), ('Editeur Y', TRUE);
    INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('tresorier', 'x', 1), ('autre', 'x', 1);
    INSERT INTO reservation (festival_id, exposant_id, createur_id) VALUES (1, 1, 1), (1, 2, 1);
  `);
  await base.transaction(async (tx) => {
    await tx.query(`INSERT INTO facture (reservation_id, numero, exposant_nom, exposant_adresse, montant_total, creee_par)
                    VALUES (1, 'F-000001', 'Editeur X', '1 rue du Jeu', 360, 1)`);
    await tx.query(LIGNE);
  });
});

afterAll(async () => {
  await base.close();
});

describe('facture émise', () => {
  it.each([
    ['id', '99'],
    ['reservation_id', '2'],
    ['numero', "'F-000099'"],
    ['exposant_nom', "'Autre'"],
    ['exposant_adresse', 'NULL'],
    ['montant_total', '1'],
    ['creee_par', '2'],
    ['emise_le', "now() - interval '1 day'"],
    ['remplace_id', '1'],
  ])('refuse de modifier « %s », même avec un changement de statut', async (colonne, valeur) => {
    const avant = await contenu();
    await expect(
      base.query(`UPDATE facture SET ${colonne} = ${valeur}, statut = 'annulee' WHERE id = 1`),
    ).rejects.toThrow();
    expect(await contenu()).toEqual(avant);
  });

  it('laisse changer le statut et ses dates', async () => {
    await base.query(`UPDATE facture SET statut = 'a_rembourser', annulee_le = now() WHERE id = 1`);
    await base.query(
      `UPDATE facture SET statut = 'remboursee', remboursee_le = now() WHERE id = 1`,
    );
    const res = await base.query('SELECT statut FROM facture WHERE id = 1');
    expect(res.rows).toEqual([{ statut: 'remboursee' }]);
  });

  it('refuse la suppression de la facture, et celle de sa réservation', async () => {
    const avant = await contenu();
    await expect(base.query('DELETE FROM facture WHERE id = 1')).rejects.toThrow(
      /ne se supprime pas/,
    );
    await expect(base.query('DELETE FROM reservation WHERE id = 1')).rejects.toThrow();
    expect(await contenu()).toEqual(avant);
  });
});

describe('lignes d’une facture émise', () => {
  it('refuse de les modifier ou de les supprimer', async () => {
    const avant = await contenu();
    await expect(base.query('UPDATE facture_ligne SET montant = 1')).rejects.toThrow(
      /ne se modifie pas/,
    );
    await expect(base.query('DELETE FROM facture_ligne')).rejects.toThrow(/ne se supprime pas/);
    expect(await contenu()).toEqual(avant);
  });

  it('refuse d’en ajouter une, même après un changement de statut', async () => {
    const avant = await contenu();
    await expect(base.query(LIGNE)).rejects.toThrow(/déjà émise/);
    await expect(
      base.transaction(async (tx) => {
        await tx.query(`UPDATE facture SET statut = 'annulee' WHERE id = 1`);
        await tx.query(LIGNE);
      }),
    ).rejects.toThrow(/déjà émise/);
    expect(await contenu()).toEqual(avant);
  });
});
