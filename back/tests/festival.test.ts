/**
 * GET /api/v1/festivals (BF12, UC2) : liste publique des festivals avec les tables disponibles.
 * Les tests tournent sur un vrai PostgreSQL en mémoire (PGlite), avec la migration et les
 * données de démonstration de db/seed : on vérifie donc aussi la requête SQL du dépôt.
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';
import { tablesPourSurface } from '../src/services/festival.service.js';

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), 'utf8');

describe('GET /api/v1/festivals', () => {
  const base = new PGlite();
  // PGlite offre la même méthode query(texte, paramètres) que le pool pg.
  const app = creerApp({
    db: base as unknown as Executeur,
    secretJwt: 'x'.repeat(32),
    cookieSecurise: false,
  });

  beforeAll(async () => {
    await base.exec(lire('../../db/migrations/001_initial.sql'));
    await base.exec(lire('../../db/migrations/002_prix_m2_repas_facultatif.sql'));
    await base.exec(lire('../../db/migrations/003_festival_archive.sql'));
    await base.exec(lire('../../db/seed/festivals-demo.sql'));
  });

  afterAll(async () => {
    await base.close();
  });

  it('est publique et range les festivals du plus récent au plus ancien', async () => {
    const res = await request(app).get('/api/v1/festivals'); // sans cookie : visiteur
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.elements.map((f: { nom: string }) => f.nom)).toEqual([
      'Festival du Jeu 2027',
      "Nuit du Jeu d'automne 2026",
      'Festival du Jeu 2026',
    ]);
  });

  it('donne nom, lieu, dates et tables disponibles par zone', async () => {
    const res = await request(app).get('/api/v1/festivals');
    expect(res.body.elements[0]).toEqual({
      id: expect.any(Number),
      nom: 'Festival du Jeu 2027',
      lieu: 'Montpellier, Corum',
      dateDebut: '2027-03-12',
      dateFin: '2027-03-14',
      creeLe: '2026-11-02T10:00:00Z',
      estArchive: false,
      zones: [
        // Grand hall : 120 - (30 présent + 20 en discussion + 6 association) ; annulée et absente ne comptent pas
        { id: expect.any(Number), nom: 'Grand hall', capacite: 120, tablesRestantes: 64 },
        // Mezzanine : 34 tables + une demande de 10 m², convertie en 3 tables (arrondi au-dessus)
        { id: expect.any(Number), nom: 'Mezzanine', capacite: 40, tablesRestantes: 3 },
        { id: expect.any(Number), nom: 'Espace enfants', capacite: 30, tablesRestantes: 18 },
      ],
    });
  });

  it('ne laisse fuir aucune information commerciale (liste blanche, ADR-002)', async () => {
    const texte = JSON.stringify((await request(app).get('/api/v1/festivals')).body);
    for (const champ of ['prix', 'remise', 'repas', 'surface', 'exposant', 'statut']) {
      expect(texte.toLowerCase()).not.toContain(champ);
    }
  });

  it('libère les tables d’un exposant considéré absent une fois le festival commencé (ADR-009)', async () => {
    await base.exec(`UPDATE festival SET date_debut = CURRENT_DATE - 1, date_fin = CURRENT_DATE + 1
                      WHERE nom = 'Festival du Jeu 2027'`);
    const res = await request(app).get('/api/v1/festivals');
    // les 20 tables de Ludikraft, encore « en discussion », sont libérées : 64 + 20
    expect(res.body.elements[0].zones[0].tablesRestantes).toBe(84);
    await base.exec(`UPDATE festival SET date_debut = '2027-03-12', date_fin = '2027-03-14'
                      WHERE nom = 'Festival du Jeu 2027'`);
  });

  it('pagine la liste', async () => {
    const res = await request(app).get('/api/v1/festivals?page=2&taille=1');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.elements).toHaveLength(1);
    expect(res.body.elements[0].nom).toBe("Nuit du Jeu d'automne 2026");
  });

  it.each(['page=0', 'taille=500', 'page=abc', 'taille=-1'])(
    'refuse une pagination invalide (%s)',
    async (q) => {
      const res = await request(app).get(`/api/v1/festivals?${q}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('DONNEES_INVALIDES');
    },
  );
});

describe('tablesPourSurface', () => {
  it.each([
    [10, 4, 3],
    [8, 4, 2],
    [4, 4, 1],
    [0.5, 4, 1],
    [9, 4.5, 2],
    [12.000000001, 4, 3],
  ])('%s m² avec des tables de %s m² donnent %s tables', (surface, taille, attendu) => {
    expect(tablesPourSurface(surface, taille)).toBe(attendu);
  });

  it('refuse une surface ou une taille nulle', () => {
    expect(() => tablesPourSurface(0, 4)).toThrow(RangeError);
    expect(() => tablesPourSurface(10, 0)).toThrow(RangeError);
  });
});
