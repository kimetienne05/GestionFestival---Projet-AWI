import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { creerApp } from '../src/app.js';

import type { Executeur } from '../src/db/pool.js';

const SECRET = 'secret-de-test-suffisamment-long-pour-hs256';

const MOT_DE_PASSE = 'mot-de-passe-de-test';

const PREFIXE = '/api/v1/utilisateurs';

const base = new PGlite();

const app = creerApp({
  db: base as unknown as Executeur,
  secretJwt: SECRET,
  cookieSecurise: false,

  transaction: (travail) => base.transaction((tx) => travail(tx as unknown as Executeur)),
});

const hache = bcrypt.hashSync(MOT_DE_PASSE, 4);

/**
 * Génère un cookie de session pour les tests.
 */
function cookiePour(
  id: number,
  login: string,
  niveau: number,
  estTresorier = false,
  anciennete = 0,
): string {
  const jeton = jwt.sign(
    { id, login, niveau, estTresorier, authentifie_le: Math.floor(Date.now() / 1000) - anciennete },
    SECRET,
    {
      algorithm: 'HS256',
      expiresIn: '2h',
    },
  );

  return `jeton=${jeton}`;
}

const admin = () => cookiePour(1, 'admin', 5);

const commercial = () => cookiePour(2, 'commercial', 4);

const tresorier = () => cookiePour(3, 'tresorier', 1, true);

const NOUVEAU = {
  login: 'nouveau',
  motDePasse: MOT_DE_PASSE,
  niveau: 2,
  estTresorier: false,
};

const MODIFICATION = {
  login: 'commercial',
  niveau: 3,
  estTresorier: true,
};

beforeAll(async () => {
  const migration = readFileSync(
    new URL('../../db/migrations/001_initial.sql', import.meta.url),
    'utf8',
  );

  await base.exec(migration);
});

/**
 * Chaque test repart d'un état identique.
 */
beforeEach(async () => {
  await base.exec(`
    TRUNCATE utilisateur, structure, festival
    RESTART IDENTITY CASCADE
  `);

  await base.query(
    `INSERT INTO utilisateur
      (
        login,
        mot_de_passe_hash,
        niveau,
        est_tresorier
      )
     VALUES
      ('admin', $1, 5, FALSE),
      ('commercial', $1, 4, FALSE),
      ('tresorier', $1, 1, TRUE),
      ('membre', $1, 1, FALSE)`,
    [hache],
  );
});

afterAll(async () => {
  await base.close();
});

/**
 * Vérification des droits sur tous les endpoints.
 */
describe('Droits des routes utilisateurs', () => {
  const routes = [
    { methode: 'get', chemin: '' },
    { methode: 'post', chemin: '' },
    { methode: 'get', chemin: '/2' },
    { methode: 'put', chemin: '/2' },
    {
      methode: 'patch',
      chemin: '/2/desactivation',
    },
    { methode: 'delete', chemin: '/2' },
  ] as const;

  it.each(routes)('refuse un visiteur : $methode $chemin', async ({ methode, chemin }) => {
    const rep = await request(app)[methode](PREFIXE + chemin);

    expect(rep.status).toBe(401);
  });

  it.each(routes)('refuse un commercial : $methode $chemin', async ({ methode, chemin }) => {
    const rep = await request(app)
      [methode](PREFIXE + chemin)
      .set('Cookie', commercial());

    expect(rep.status).toBe(403);
  });

  it.each(routes)(
    'refuse un trésorier non administrateur : $methode $chemin',
    async ({ methode, chemin }) => {
      const rep = await request(app)
        [methode](PREFIXE + chemin)
        .set('Cookie', tresorier());

      expect(rep.status).toBe(403);
    },
  );
});

/**
 * Liste et détail des comptes.
 */
describe('GET /utilisateurs', () => {
  it('liste les utilisateurs sans leurs mots de passe', async () => {
    const rep = await request(app).get(PREFIXE).set('Cookie', admin());

    expect(rep.status).toBe(200);
    expect(rep.body.total).toBe(4);
    expect(rep.body.elements).toHaveLength(4);

    expect(rep.body.elements[0]).toEqual({
      id: 1,
      login: 'admin',
      niveau: 5,
      estTresorier: false,
      actif: true,
    });
  });

  it('applique la pagination', async () => {
    const rep = await request(app).get(`${PREFIXE}?page=2&taille=2`).set('Cookie', admin());

    expect(rep.status).toBe(200);
    expect(rep.body.total).toBe(4);
    expect(rep.body.elements).toHaveLength(2);
    expect(rep.body.elements[0].id).toBe(3);
  });

  it('refuse une pagination invalide', async () => {
    const rep = await request(app).get(`${PREFIXE}?page=0`).set('Cookie', admin());

    expect(rep.status).toBe(400);
  });

  it('récupère un utilisateur par son identifiant', async () => {
    const rep = await request(app).get(`${PREFIXE}/2`).set('Cookie', admin());

    expect(rep.status).toBe(200);

    expect(rep.body).toEqual({
      id: 2,
      login: 'commercial',
      niveau: 4,
      estTresorier: false,
      actif: true,
    });
  });

  it('renvoie 404 si le compte est inexistant', async () => {
    const rep = await request(app).get(`${PREFIXE}/999`).set('Cookie', admin());

    expect(rep.status).toBe(404);
    expect(rep.body.code).toBe('INTROUVABLE');
  });

  it.each(['abc', '-1', '0', '1.5', '2147483648'])(
    'refuse un identifiant invalide : %s',
    async (id) => {
      const rep = await request(app).get(`${PREFIXE}/${id}`).set('Cookie', admin());

      expect(rep.status).toBe(404);
    },
  );

  it('rejette un mot de passe de moins de 12 caractères', async () => {
    const reponse = await request(app)
      .post(PREFIXE)
      .set('Cookie', admin())
      .send({
        ...NOUVEAU,
        // autres champs obligatoires du compte
        motDePasse: 'court',
      });

    expect(reponse.status).toBe(400);
  });
});

/**
 * Création des comptes.
 */
describe('POST /utilisateurs', () => {
  it('crée un compte et hache son mot de passe', async () => {
    const rep = await request(app).post(PREFIXE).set('Cookie', admin()).send(NOUVEAU);

    expect(rep.status).toBe(201);

    expect(rep.headers.location).toBe(`${PREFIXE}/${rep.body.id}`);

    expect(rep.body).toEqual({
      id: expect.any(Number),
      login: 'nouveau',
      niveau: 2,
      estTresorier: false,
      actif: true,
    });

    const resultat = await base.query<{
      mot_de_passe_hash: string;
    }>(
      `SELECT mot_de_passe_hash
       FROM utilisateur
       WHERE id = $1`,
      [rep.body.id],
    );

    const hash = resultat.rows[0]!.mot_de_passe_hash;

    expect(hash).not.toBe(MOT_DE_PASSE);

    expect(await bcrypt.compare(MOT_DE_PASSE, hash)).toBe(true);
  });

  it('refuse un login déjà utilisé', async () => {
    const rep = await request(app)
      .post(PREFIXE)
      .set('Cookie', admin())
      .send({
        ...NOUVEAU,
        login: 'commercial',
      });

    expect(rep.status).toBe(409);

    expect(rep.body.code).toBe('LOGIN_DEJA_UTILISE');
  });

  it.each([
    { login: '' },
    { login: '   ' },
    { login: 'a'.repeat(61) },
    { motDePasse: '' },
    { motDePasse: 'a'.repeat(73) },
    { niveau: 0 },
    { niveau: 6 },
    { niveau: 2.5 },
    { niveau: '5' },
    { estTresorier: 'true' },
    { estTresorier: null },
  ])('refuse les données invalides : %j', async (champs) => {
    const rep = await request(app)
      .post(PREFIXE)
      .set('Cookie', admin())
      .send({
        ...NOUVEAU,
        ...champs,
      });

    expect(rep.status).toBe(400);

    expect(rep.body.code).toBe('DONNEES_INVALIDES');
  });
});

/**
 * Modification des comptes.
 */
describe('PUT /utilisateurs/:id', () => {
  it('modifie le niveau et le rôle trésorier', async () => {
    const rep = await request(app).put(`${PREFIXE}/2`).set('Cookie', admin()).send(MODIFICATION);

    expect(rep.status).toBe(200);

    expect(rep.body).toEqual({
      id: 2,
      login: 'commercial',
      niveau: 3,
      estTresorier: true,
      actif: true,
    });
  });

  it('refuse un login appartenant à un autre compte', async () => {
    const rep = await request(app)
      .put(`${PREFIXE}/2`)
      .set('Cookie', admin())
      .send({
        ...MODIFICATION,
        login: 'tresorier',
      });

    expect(rep.status).toBe(409);

    expect(rep.body.code).toBe('LOGIN_DEJA_UTILISE');
  });

  it('refuse la rétrogradation du dernier administrateur', async () => {
    const rep = await request(app).put(`${PREFIXE}/1`).set('Cookie', admin()).send({
      login: 'admin',
      niveau: 4,
      estTresorier: false,
    });

    expect(rep.status).toBe(409);

    expect(rep.body.code).toBe('DERNIER_ADMINISTRATEUR');
  });

  it('autorise la rétrogradation si un autre admin est actif', async () => {
    await base.query(`
      UPDATE utilisateur
      SET niveau = 5
      WHERE id = 2
    `);

    const rep = await request(app).put(`${PREFIXE}/1`).set('Cookie', admin()).send({
      login: 'admin',
      niveau: 4,
      estTresorier: false,
    });

    expect(rep.status).toBe(200);
    expect(rep.body.niveau).toBe(4);
  });

  it('renvoie 404 pour un compte inexistant', async () => {
    const rep = await request(app).put(`${PREFIXE}/999`).set('Cookie', admin()).send(MODIFICATION);

    expect(rep.status).toBe(404);
  });
});

/**
 * Désactivation des comptes.
 */
describe('PATCH /utilisateurs/:id/desactivation', () => {
  it('désactive un compte sans le supprimer', async () => {
    const rep = await request(app).patch(`${PREFIXE}/2/desactivation`).set('Cookie', admin());

    expect(rep.status).toBe(200);
    expect(rep.body.actif).toBe(false);

    const resultat = await base.query<{
      actif: boolean;
    }>(
      `SELECT actif
       FROM utilisateur
       WHERE id = 2`,
    );

    expect(resultat.rows[0]!.actif).toBe(false);
  });

  it('empêche un compte désactivé de se connecter', async () => {
    await request(app).patch(`${PREFIXE}/2/desactivation`).set('Cookie', admin());

    const rep = await request(app).post('/api/v1/auth/connexion').send({
      login: 'commercial',
      motDePasse: MOT_DE_PASSE,
    });

    expect(rep.status).toBe(401);
  });

  it('refuse la désactivation du dernier administrateur', async () => {
    const rep = await request(app).patch(`${PREFIXE}/1/desactivation`).set('Cookie', admin());

    expect(rep.status).toBe(409);

    expect(rep.body.code).toBe('DERNIER_ADMINISTRATEUR');
  });

  it('renvoie 404 pour un compte inexistant', async () => {
    const rep = await request(app).patch(`${PREFIXE}/999/desactivation`).set('Cookie', admin());

    expect(rep.status).toBe(404);
  });
});

/**
 * Suppression des comptes.
 */
describe('DELETE /utilisateurs/:id', () => {
  it('supprime un compte sans action enregistrée', async () => {
    const rep = await request(app).delete(`${PREFIXE}/4`).set('Cookie', admin());

    expect(rep.status).toBe(204);
    expect(rep.text).toBe('');

    const resultat = await base.query(
      `SELECT id
       FROM utilisateur
       WHERE id = 4`,
    );

    expect(resultat.rows).toHaveLength(0);
  });

  it('refuse la suppression du dernier administrateur', async () => {
    const rep = await request(app).delete(`${PREFIXE}/1`).set('Cookie', admin());

    expect(rep.status).toBe(409);

    expect(rep.body.code).toBe('DERNIER_ADMINISTRATEUR');
  });

  it('refuse de supprimer un compte possédant une réservation', async () => {
    await base.exec(`
      INSERT INTO structure (nom)
      VALUES ('Exposant de test');

      INSERT INTO festival (
        nom,
        lieu,
        date_debut,
        date_fin,
        surface_totale_m2
      )
      VALUES (
        'Festival test',
        'Montpellier',
        '2028-01-01',
        '2028-01-03',
        1000
      );

      INSERT INTO reservation (
        festival_id,
        exposant_id,
        createur_id
      )
      VALUES (1, 1, 2);
    `);

    const rep = await request(app).delete(`${PREFIXE}/2`).set('Cookie', admin());

    expect(rep.status).toBe(409);

    expect(rep.body.code).toBe('UTILISATEUR_AVEC_ACTIONS');

    // La désactivation reste autorisée.
    const desactivation = await request(app)
      .patch(`${PREFIXE}/2/desactivation`)
      .set('Cookie', admin());

    expect(desactivation.status).toBe(200);
    expect(desactivation.body.actif).toBe(false);

    const reservations = await base.query(
      `SELECT id
       FROM reservation
       WHERE createur_id = 2`,
    );

    expect(reservations.rows).toHaveLength(1);
  });

  it('renvoie 404 pour un compte inexistant', async () => {
    const rep = await request(app).delete(`${PREFIXE}/999`).set('Cookie', admin());

    expect(rep.status).toBe(404);
  });
});

/**
 * Protection des opérations sensibles.
 */
describe('Sécurité des comptes - ADR-006', () => {
  it('refuse une authentification ancienne', async () => {
    const ancienCookie = cookiePour(1, 'admin', 5, false, 16 * 60);

    const rep = await request(app).post(PREFIXE).set('Cookie', ancienCookie).send(NOUVEAU);

    expect(rep.status).toBe(401);

    expect(rep.body.code).toBe('REAUTHENTIFICATION_REQUISE');
  });

  it('refuse un ancien JWT après une rétrogradation', async () => {
    const ancienCookie = admin();

    await base.query(`
      UPDATE utilisateur
      SET niveau = 4
      WHERE id = 1
    `);

    const rep = await request(app).get(PREFIXE).set('Cookie', ancienCookie);

    expect(rep.status).toBe(403);
  });

  it('refuse un ancien JWT après une désactivation', async () => {
    const ancienCookie = admin();

    await base.query(`
      UPDATE utilisateur
      SET actif = FALSE
      WHERE id = 1
    `);

    const rep = await request(app).get(PREFIXE).set('Cookie', ancienCookie);

    expect(rep.status).toBe(401);

    expect(rep.body.code).toBe('COMPTE_INACTIF');
  });

  it('renouvelle une authentification après confirmation du mot de passe', async () => {
    const ancienCookie = cookiePour(1, 'admin', 5, false, 16 * 60);

    const confirmation = await request(app)
      .post('/api/v1/auth/confirmation')
      .set('Cookie', ancienCookie)
      .send({
        motDePasse: MOT_DE_PASSE,
      });

    expect(confirmation.status).toBe(200);

    const nouveauCookie = confirmation.headers['set-cookie']![0]!.split(';')[0]!;

    const rep = await request(app).get(PREFIXE).set('Cookie', nouveauCookie);

    expect(rep.status).toBe(200);
  });

  it('refuse une confirmation avec un mauvais mot de passe', async () => {
    const rep = await request(app).post('/api/v1/auth/confirmation').set('Cookie', admin()).send({
      motDePasse: 'incorrect',
    });

    expect(rep.status).toBe(401);
  });
});
