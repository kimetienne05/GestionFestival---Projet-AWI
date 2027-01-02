/**
 * Structures (BF4, UC3 ; annexe G) : liste filtrée, fiche, droits. Les contacts ont leurs propres tests.
 * Sur un vrai PostgreSQL en mémoire (PGlite), avec les migrations et les données de démonstration.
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
});

/** Cookie de session de chaque compte de test. */
const cookies: Record<string, string> = {};

async function cookiePour(login: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/connexion')
    .send({ login, motDePasse: MOT_DE_PASSE });
  expect(res.status).toBe(200);
  return res.headers['set-cookie']![0]!.split(';')[0]!;
}

/** Identifiant d'une structure des données de démonstration. */
async function idDe(nom: string): Promise<number> {
  const res = await base.query<{ id: number }>('SELECT id FROM structure WHERE nom = $1', [nom]);
  return res.rows[0]!.id;
}

const NOUVELLE = {
  nom: 'Asmodee',
  email: 'salons@asmodee.example',
  telephone: '01 34 52 19 70',
  adresse: null,
  ville: 'Guyancourt',
  pays: 'France',
  logoUrl: null,
  estEditeur: true,
  estDistributeur: true,
  estExposant: false,
};

beforeAll(async () => {
  await base.exec(lire('../../db/migrations/001_initial.sql'));
  await base.exec(lire('../../db/migrations/002_prix_m2_repas_facultatif.sql'));
  await base.exec(lire('../../db/migrations/003_festival_archive.sql'));
  await base.exec(lire('../../db/seed/festivals-demo.sql'));
  const hache = bcrypt.hashSync(MOT_DE_PASSE, 4); // coût 4 : tests rapides
  await base.query(
    `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier) VALUES
       ('admin', $1, 5, FALSE), ('commercial', $1, 4, FALSE), ('plan', $1, 3, FALSE),
       ('jeux', $1, 2, FALSE), ('membre', $1, 1, FALSE), ('tresorier', $1, 1, TRUE)`,
    [hache],
  );
  for (const login of ['admin', 'commercial', 'plan', 'jeux', 'membre', 'tresorier']) {
    cookies[login] = await cookiePour(login);
  }
});

afterAll(async () => {
  await base.close();
});

describe('GET /api/v1/structures', () => {
  it('trie par nom, sans tenir compte de la casse, et pagine', async () => {
    const res = await request(app)
      .get('/api/v1/structures?taille=3')
      .set('Cookie', cookies['membre']!);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(7);
    expect(res.body.elements.map((s: { nom: string }) => s.nom)).toEqual([
      'Animajeux',
      'Association Festival de jeux',
      'Atelier Pions & Cie',
    ]);
  });

  it('donne tous les champs en camelCase', async () => {
    const res = await request(app)
      .get('/api/v1/structures?recherche=ludikraft')
      .set('Cookie', cookies['commercial']!);
    expect(res.body.elements).toEqual([
      {
        id: expect.any(Number),
        nom: 'Ludikraft',
        email: 'bonjour@ludikraft.example',
        telephone: null,
        adresse: null,
        ville: 'Montpellier',
        pays: null,
        logoUrl: null,
        estEditeur: true,
        estDistributeur: false,
        estExposant: true,
        estAssociation: false,
        clientDouteux: false,
      },
    ]);
  });

  it('filtre par rôle : les structures qui ont l’un des rôles demandés', async () => {
    const distributeurs = await request(app)
      .get('/api/v1/structures?role=distributeur')
      .set('Cookie', cookies['membre']!);
    expect(distributeurs.body.elements.map((s: { nom: string }) => s.nom)).toEqual([
      'Dé Rouge Distribution',
    ]);
    const editeurs = await request(app)
      .get('/api/v1/structures?role=editeur')
      .set('Cookie', cookies['membre']!);
    expect(editeurs.body.total).toBe(5);
  });

  it('cherche dans la ville, et traite % comme un caractère ordinaire', async () => {
    const sete = await request(app)
      .get('/api/v1/structures?recherche=s%C3%A8te')
      .set('Cookie', cookies['membre']!);
    expect(sete.body.elements.map((s: { nom: string }) => s.nom)).toEqual(['Les Jeux du Phare']);
    const pourcent = await request(app)
      .get('/api/v1/structures?recherche=%25')
      .set('Cookie', cookies['membre']!);
    expect(pourcent.body.total).toBe(0);
  });

  it('trie par ville, en ordre décroissant', async () => {
    const res = await request(app)
      .get('/api/v1/structures?tri=ville&ordre=desc&taille=2')
      .set('Cookie', cookies['membre']!);
    expect(res.body.elements.map((s: { ville: string }) => s.ville)).toEqual(['Toulouse', 'Sète']);
  });

  it('refuse un rôle ou un tri inconnu (400)', async () => {
    for (const requete of ['role=animateur', 'tri=email', 'ordre=haut', 'taille=0']) {
      const res = await request(app)
        .get(`/api/v1/structures?${requete}`)
        .set('Cookie', cookies['membre']!);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('DONNEES_INVALIDES');
    }
  });
});

describe('Fiche d’une structure', () => {
  it('crée, lit puis modifie une structure (commercial)', async () => {
    const creation = await request(app)
      .post('/api/v1/structures')
      .set('Cookie', cookies['commercial']!)
      .send(NOUVELLE);
    expect(creation.status).toBe(201);
    expect(creation.headers['location']).toBe(`/api/v1/structures/${creation.body.id}`);
    expect(creation.body).toMatchObject({ ...NOUVELLE, clientDouteux: false });

    const lecture = await request(app)
      .get(`/api/v1/structures/${creation.body.id}`)
      .set('Cookie', cookies['membre']!);
    expect(lecture.status).toBe(200);
    expect(lecture.body.nom).toBe('Asmodee');

    const modification = await request(app)
      .put(`/api/v1/structures/${creation.body.id}`)
      .set('Cookie', cookies['commercial']!)
      .send({ ...NOUVELLE, ville: 'Paris', estExposant: true });
    expect(modification.status).toBe(200);
    expect(modification.body).toMatchObject({ ville: 'Paris', estExposant: true });
  });

  it('refuse un nom vide ou une adresse électronique invalide (400)', async () => {
    for (const corps of [
      { ...NOUVELLE, nom: '  ' },
      { ...NOUVELLE, email: 'pas-une-adresse' },
    ]) {
      const res = await request(app)
        .post('/api/v1/structures')
        .set('Cookie', cookies['commercial']!)
        .send(corps);
      expect(res.status).toBe(400);
    }
  });

  it('refuse un logo dont l’adresse n’est pas en https (400)', async () => {
    const id = await idDe('Ludikraft');
    for (const logoUrl of [
      'javascript:alert(1)',
      'http://exemple.test/logo.png',
      'data:image/png;base64,AAAA',
      'logo.png',
      'https://',
      'https://exemple.test/mon logo.png',
    ]) {
      for (const requete of [
        request(app).post('/api/v1/structures'),
        request(app).put(`/api/v1/structures/${id}`),
      ]) {
        const res = await requete
          .set('Cookie', cookies['commercial']!)
          .send({ ...NOUVELLE, logoUrl });
        expect({ logoUrl, statut: res.status }).toEqual({ logoUrl, statut: 400 });
        expect(res.body.code).toBe('DONNEES_INVALIDES');
      }
    }
  });

  it('accepte un logo en https', async () => {
    const logoUrl = 'https://exemple.test/logo.png?v=2';
    const res = await request(app)
      .post('/api/v1/structures')
      .set('Cookie', cookies['commercial']!)
      .send({ ...NOUVELLE, nom: 'Avec logo', logoUrl });
    expect(res.status).toBe(201);
    expect(res.body.logoUrl).toBe(logoUrl);
    await base.query('DELETE FROM structure WHERE id = $1', [res.body.id]);
  });

  it('ne laisse pas modifier « client douteux » ni « association » (400)', async () => {
    const res = await request(app)
      .put(`/api/v1/structures/${await idDe('Ludikraft')}`)
      .set('Cookie', cookies['commercial']!)
      .send({ ...NOUVELLE, nom: 'Ludikraft', clientDouteux: false });
    expect(res.status).toBe(400);
  });

  it('répond 404 pour une structure inconnue', async () => {
    const res = await request(app)
      .get('/api/v1/structures/999999')
      .set('Cookie', cookies['membre']!);
    expect(res.status).toBe(404);
  });

  it('refuse de supprimer une structure qui a des réservations (409)', async () => {
    const res = await request(app)
      .delete(`/api/v1/structures/${await idDe('Ludikraft')}`)
      .set('Cookie', cookies['commercial']!);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STRUCTURE_UTILISEE');
  });

  it('supprime une structure sans réservation, avec ses contacts', async () => {
    const creee = await request(app)
      .post('/api/v1/structures')
      .set('Cookie', cookies['commercial']!)
      .send({ ...NOUVELLE, nom: 'Éphémère' });
    await base.query("INSERT INTO contact (structure_id, nom) VALUES ($1, 'Martin')", [
      creee.body.id,
    ]);
    const res = await request(app)
      .delete(`/api/v1/structures/${creee.body.id}`)
      .set('Cookie', cookies['commercial']!);
    expect(res.status).toBe(204);
    const restants = await base.query('SELECT 1 FROM contact WHERE structure_id = $1', [
      creee.body.id,
    ]);
    expect(restants.rows).toHaveLength(0);
  });
});

/**
 * Matrice des droits (annexe C) : code attendu pour chaque compte et chaque route.
 * 401 : visiteur sans compte ; 403 : droits insuffisants ; autre : la route a été atteinte.
 * Test à ne jamais supprimer ni affaiblir (règles du back).
 */
describe('Matrice des droits des structures (annexe C)', () => {
  const comptes = ['visiteur', 'membre', 'jeux', 'plan', 'tresorier', 'commercial', 'admin'];

  type Cas = {
    route: string;
    appel: (id: number) => request.Test;
    autorises: string[]; // les autres comptes connectés reçoivent 403, le visiteur 401
  };

  const tous = ['membre', 'jeux', 'plan', 'tresorier', 'commercial', 'admin'];
  const commerciaux = ['commercial', 'admin'];

  const cas: Cas[] = [
    {
      route: 'GET /structures',
      appel: () => request(app).get('/api/v1/structures'),
      autorises: tous,
    },
    {
      route: 'GET /structures/:id',
      appel: (id) => request(app).get(`/api/v1/structures/${id}`),
      autorises: tous,
    },
    {
      route: 'POST /structures',
      appel: () =>
        request(app)
          .post('/api/v1/structures')
          .send({ ...NOUVELLE, nom: 'Droits' }),
      autorises: commerciaux,
    },
    {
      route: 'PUT /structures/:id',
      appel: (id) =>
        request(app)
          .put(`/api/v1/structures/${id}`)
          .send({ ...NOUVELLE, nom: 'Atelier Pions & Cie' }),
      autorises: commerciaux,
    },
  ];

  for (const { route, appel, autorises } of cas) {
    it(route, async () => {
      const id = await idDe('Atelier Pions & Cie');
      for (const compte of comptes) {
        const requete = appel(id);
        if (compte !== 'visiteur') requete.set('Cookie', cookies[compte]!);
        const res = await requete;
        const attendu = compte === 'visiteur' ? 401 : autorises.includes(compte) ? 'ok' : 403;
        const obtenu = res.status === 401 || res.status === 403 ? res.status : 'ok';
        expect({ compte, statut: obtenu }).toEqual({ compte, statut: attendu });
        if (obtenu === 'ok') expect(res.status).toBeLessThan(300);
      }
    });
  }

  it.each([
    ['membre', false],
    ['jeux', false],
    ['plan', false],
    ['tresorier', true],
    ['commercial', true],
    ['admin', true],
  ] as const)('« client douteux » dans la liste et la fiche : %s → %s', async (compte, visible) => {
    const id = await idDe('Atelier Pions & Cie');
    const liste = await request(app).get('/api/v1/structures').set('Cookie', cookies[compte]!);
    const fiche = await request(app)
      .get(`/api/v1/structures/${id}`)
      .set('Cookie', cookies[compte]!);
    expect(liste.body.elements.length).toBeGreaterThan(0);
    for (const structure of [...liste.body.elements, fiche.body]) {
      expect('clientDouteux' in structure).toBe(visible);
    }
  });

  it('DELETE /structures/:id : commercial seulement', async () => {
    const id = await idDe('Atelier Pions & Cie');
    for (const compte of ['membre', 'jeux', 'plan', 'tresorier']) {
      const res = await request(app)
        .delete(`/api/v1/structures/${id}`)
        .set('Cookie', cookies[compte]!);
      expect(res.status).toBe(403);
    }
    const visiteur = await request(app).delete(`/api/v1/structures/${id}`);
    expect(visiteur.status).toBe(401);
  });
});
