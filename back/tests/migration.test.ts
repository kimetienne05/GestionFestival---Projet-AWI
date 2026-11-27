/**
 * Tests de la migration initiale (db/migrations/001_initial.sql).
 *
 * Ils vérifient que le schéma s'applique, puis que la base elle-même fait respecter
 * les règles du DAT : contraintes, suppressions refusées ou en cascade, factures immuables.
 *
 * Ils utilisent PGlite : un vrai PostgreSQL compilé pour tourner dans Node, en mémoire.
 * Rien à installer, pas de Docker : `npm test` suffit, sur un poste comme dans la CI.
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const MIGRATION = readFileSync(new URL('../../db/migrations/001_initial.sql', import.meta.url), 'utf8');

describe('migration 001_initial.sql', () => {
    // Une base PostgreSQL en mémoire, propre à ce fichier de tests.
    const base = new PGlite();

    /** Exécute une ou plusieurs requêtes SQL et renvoie les lignes de la dernière. */
    async function executer(sql: string) {
        const resultats = await base.exec(sql);
        return resultats.at(-1)?.rows ?? [];
    }

    afterAll(async () => {
        await base.close();
    });

    // Avant chaque test : on repart d'une base vide, puis on applique la migration
    // dans une transaction, comme le fera le lanceur de migrations (#67).
    beforeEach(async () => {
        await executer('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
        await executer(`BEGIN; ${MIGRATION}; COMMIT;`);
    });

    /** Insère un jeu de données minimal : un festival, une zone, un exposant, un compte, une réservation. */
    async function donneesDeBase() {
        await executer(`
            INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
            VALUES ('Festival 2027', 'Montpellier', '2027-03-12', '2027-03-14', 4000);
            INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table) VALUES (1, 'Premium', 100, 120);
            INSERT INTO structure (nom, est_editeur, est_exposant) VALUES ('Editeur X', true, true);
            INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('commercial', 'hache', 4);
            INSERT INTO reservation (festival_id, exposant_id, createur_id) VALUES (1, 1, 1);
        `);
    }

    /** Ajoute une facture émise, avec une ligne, à la réservation 1. */
    async function factureEmise() {
        await executer(`
            INSERT INTO facture (reservation_id, numero, exposant_nom, montant_total, creee_par)
            VALUES (1, 'F-2027-001', 'Editeur X', 360, 1);
            INSERT INTO facture_ligne (facture_id, libelle, quantite, prix_unitaire, montant)
            VALUES (1, 'Premium - 3 tables', 3, 120, 360);
        `);
    }

    // --- Structure générale -------------------------------------------------

    it('crée les 16 tables du modèle de données', async () => {
        const lignes = await executer(
            `SELECT count(*)::int AS n FROM information_schema.tables
             WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
        );
        expect(lignes).toEqual([{ n: 16 }]);
    });

    it('a un index sur chaque clé étrangère', async () => {
        const lignes = await executer(`
            SELECT c.conrelid::regclass::text AS table_fk
            FROM pg_constraint c
            WHERE c.contype = 'f'
              AND NOT EXISTS (SELECT 1 FROM pg_index i
                              WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])`);
        expect(lignes).toEqual([]);
    });

    // --- Contraintes ----------------------------------------------------------

    it('refuse deux festivals du même nom (UNIQUE)', async () => {
        await donneesDeBase();
        await expect(
            executer(`INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
                      VALUES ('Festival 2027', 'Nîmes', '2027-05-01', '2027-05-02', 1000)`),
        ).rejects.toMatchObject({ code: '23505' }); // 23505 : violation d'unicité
    });

    it('refuse une date de fin avant la date de début (CHECK)', async () => {
        await expect(
            executer(`INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2)
                      VALUES ('F', 'Nîmes', '2027-05-02', '2027-05-01', 1000)`),
        ).rejects.toMatchObject({ code: '23514' }); // 23514 : violation de CHECK
    });

    it('refuse un niveau de compte hors de 1 à 5 (ADR-013)', async () => {
        await expect(
            executer(`INSERT INTO utilisateur (login, mot_de_passe_hash, niveau) VALUES ('x', 'h', 6)`),
        ).rejects.toMatchObject({ code: '23514' });
    });

    it('accepte une structure à la fois éditrice et exposante (ADR-011)', async () => {
        await donneesDeBase();
        const lignes = await executer('SELECT est_editeur, est_exposant FROM structure WHERE id = 1');
        expect(lignes).toEqual([{ est_editeur: true, est_exposant: true }]);
    });

    it('refuse une deuxième réservation du même exposant sur le même festival', async () => {
        await donneesDeBase();
        await expect(
            executer('INSERT INTO reservation (festival_id, exposant_id, createur_id) VALUES (1, 1, 1)'),
        ).rejects.toMatchObject({ code: '23505' });
    });

    // --- Suppressions ---------------------------------------------------------

    it('refuse de supprimer un festival qui a des réservations (RESTRICT)', async () => {
        await donneesDeBase();
        // PostgreSQL 17 et plus renvoient 23001 (restrict_violation) pour ON DELETE RESTRICT ;
        // les versions précédentes renvoyaient 23503 (foreign_key_violation).
        await expect(executer('DELETE FROM festival WHERE id = 1')).rejects.toSatisfy(
            (erreur: { code: string }) => ['23001', '23503'].includes(erreur.code),
        );
    });

    it('supprime les contacts avec leur structure (CASCADE)', async () => {
        await executer(`
            INSERT INTO structure (nom) VALUES ('Sans réservation');
            INSERT INTO contact (structure_id, nom) VALUES (1, 'Martin');
            DELETE FROM structure WHERE id = 1;
        `);
        const lignes = await executer('SELECT count(*)::int AS n FROM contact');
        expect(lignes).toEqual([{ n: 0 }]);
    });

    // --- Factures immuables (ADR-003, ADR-007) --------------------------------

    it('laisse changer le statut d’une facture (annulation)', async () => {
        await donneesDeBase();
        await factureEmise();
        await executer(`UPDATE facture SET statut = 'annulee', annulee_le = now() WHERE id = 1`);
        const lignes = await executer('SELECT statut FROM facture WHERE id = 1');
        expect(lignes).toEqual([{ statut: 'annulee' }]);
    });

    it('refuse de modifier le contenu d’une facture émise', async () => {
        await donneesDeBase();
        await factureEmise();
        await expect(executer('UPDATE facture SET montant_total = 1 WHERE id = 1')).rejects.toThrow(
            /ne se modifie pas/,
        );
    });

    it('refuse de supprimer une facture', async () => {
        await donneesDeBase();
        await factureEmise();
        await expect(executer('DELETE FROM facture WHERE id = 1')).rejects.toThrow(/ne se supprime pas/);
    });

    it('refuse de modifier ou de supprimer une ligne de facture', async () => {
        await donneesDeBase();
        await factureEmise();
        await expect(executer('UPDATE facture_ligne SET montant = 1')).rejects.toThrow(/ligne de facture/);
        await expect(executer('DELETE FROM facture_ligne')).rejects.toThrow(/ligne de facture/);
    });

    // --- Numérotation et avoirs (ADR-014) -------------------------------------

    /** Prend le numéro suivant, comme le fera le service de facturation. */
    const NUMERO_SUIVANT = 'UPDATE compteur_piece SET dernier_numero = dernier_numero + 1 RETURNING dernier_numero';

    it('ne laisse pas de trou dans la numérotation si une création échoue', async () => {
        await executer(`BEGIN; ${NUMERO_SUIVANT}; ROLLBACK;`); // création abandonnée
        const lignes = await executer(NUMERO_SUIVANT);
        expect(lignes).toEqual([{ dernier_numero: 1 }]);       // le numéro 1 n'a pas été perdu
    });

    it('accepte un avoir qui référence la facture qu’il annule, avec un montant négatif', async () => {
        await donneesDeBase();
        await factureEmise();
        await executer(`
      INSERT INTO facture (type, reservation_id, avoir_de_id, numero, exposant_nom, montant_total, creee_par)
        VALUES ('avoir', 1, 1, 'A-000002', 'Editeur X', -360, 1);
      UPDATE facture SET statut = 'annulee', annulee_le = now() WHERE id = 1;
    `);
        const lignes = await executer('SELECT type, montant_total FROM facture ORDER BY id');
        expect(lignes).toEqual([
            { type: 'facture', montant_total: '360.00' },
            { type: 'avoir', montant_total: '-360.00' },
        ]);
    });

    it('refuse un avoir sans facture d’origine, ou de montant positif', async () => {
        await donneesDeBase();
        await factureEmise();
        await expect(
            executer(`INSERT INTO facture (type, reservation_id, numero, exposant_nom, montant_total, creee_par)
                VALUES ('avoir', 1, 'A-1', 'X', -10, 1)`),
        ).rejects.toMatchObject({ code: '23514' });
        await expect(
            executer(`INSERT INTO facture (type, reservation_id, avoir_de_id, numero, exposant_nom, montant_total, creee_par)
                VALUES ('avoir', 1, 1, 'A-2', 'X', 10, 1)`),
        ).rejects.toMatchObject({ code: '23514' });
    });

    // --- Statut effectif (ADR-009) ---------------------------------------------

    it('considère absent un exposant sans réponse une fois le festival commencé', async () => {
        await donneesDeBase();
        await executer(`UPDATE festival SET date_debut = CURRENT_DATE - 1, date_fin = CURRENT_DATE + 1`);
        const lignes = await executer('SELECT statut, statut_effectif FROM v_reservation_statut WHERE id = 1');
        expect(lignes).toEqual([{ statut: 'pas_contacte', statut_effectif: 'considere_absent' }]);
    });
});