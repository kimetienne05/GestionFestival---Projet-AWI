/**
 * Tests de l'authentification et des droits.
 * Ils tournent sans PostgreSQL : le service reçoit un faux dépôt en mémoire,
 * et supertest envoie de vraies requêtes HTTP à l'application, sans ouvrir de port.
 */

import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { creerApp } from '../src/app.js';
import { DUREE_JETON_HEURES } from '../src/config.js';
import { creerAuthentifier } from '../src/middlewares/authentifier.js';
import { exigerNiveau, exigerRole } from '../src/middlewares/droits.js';
import { gestionErreurs } from '../src/middlewares/gestion-erreurs.js';
import { creerAuthService } from '../src/services/auth.service.js';

const SECRET = 'secret-de-test-suffisamment-long-pour-hs256';
const MOT_DE_PASSE = 'bon-mot-de-passe';

// Données de test

// Coût bcrypt de 4 (au lieu de 12) : les tests restent rapides.

const hache = bcrypt.hashSync(MOT_DE_PASSE, 4);

// Trois comptes : un commercial (niveau 4), un trésorier de niveau 1, un compte désactivé.

const comptes = [
  {
    id: 1,
    login: 'commercial',
    motDePasseHash: hache,
    niveau: 4 as const,
    estTresorier: false,
    actif: true,
  },
  {
    id: 2,
    login: 'tresorier',
    motDePasseHash: hache,
    niveau: 1 as const,
    estTresorier: true,
    actif: true,
  },
  {
    id: 3,
    login: 'ancien',
    motDePasseHash: hache,
    niveau: 4 as const,
    estTresorier: false,
    actif: false,
  },
];

// Faux dépôt : cherche dans la liste ci-dessus au lieu de la base.

const depotFactice = {
  trouverParLogin: async (login: string) => comptes.find((c) => c.login === login) ?? null,
  trouverParId: async (id: number) => comptes.find((c) => c.id === id) ?? null,
  changerMotDePasse: async () => {}, // testé sur une vraie base : mot-de-passe.test.ts
};

const authService = creerAuthService(depotFactice, SECRET);

// Relecture du compte par authentifier.
const depotProfil = {
  trouverProfilParId: async (id: number) => comptes.find((c) => c.id === id) ?? null,
};

// Application complète, avec une fausse base (seule la route /sante l'utiliserait).

const app = creerApp({
  db: {
    query: async (_sql: string, params?: unknown[]) => ({
      rows: comptes
        .filter((c) => c.id === params?.[0])
        .map((c) => ({ ...c, est_tresorier: c.estTresorier })),
    }),
  } as never,
  secretJwt: SECRET,
  cookieSecurise: true,
  authService,
});

/** Renvoie l'en-tête Cookie d'un compte connecté, prêt à être joint à une requête. */

async function cookiePour(login: string): Promise<string> {
  const { jeton } = await authService.connecter(login, MOT_DE_PASSE);
  return `jeton=${jeton}`;
}

/** Avance l'horloge (Date seulement : supertest a besoin des vrais minuteurs). */

function avancerDe(secondes: number): void {
  vi.setSystemTime(Date.now() + secondes * 1000);
}

afterEach(() => {
  vi.useRealTimers();
});

// Connexion

describe('POST /api/v1/auth/connexion', () => {
  it('connecte et pose un cookie HttpOnly, Secure, SameSite=Strict', async () => {
    const rep = await request(app)
      .post('/api/v1/auth/connexion')
      .send({ login: 'commercial', motDePasse: MOT_DE_PASSE });

    expect(rep.status).toBe(200);
    // Le front reçoit le profil…
    expect(rep.body).toEqual({ id: 1, login: 'commercial', niveau: 4, tresorier: false });
    // … mais jamais le jeton, qui reste dans le cookie (ADR-006).
    expect(rep.body).not.toHaveProperty('jeton');

    const cookie = String(rep.headers['set-cookie']);
    expect(cookie).toMatch(/jeton=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Max-Age=7200/); // 2 h (ADR-006)
  });

  // Même réponse dans les trois cas : on ne révèle pas si le login existe.
  it.each([
    ['mauvais mot de passe', 'commercial', 'faux'],
    ['login inconnu', 'personne', MOT_DE_PASSE],
    ['compte désactivé', 'ancien', MOT_DE_PASSE],
  ])('renvoie le même 401 pour : %s', async (_cas, login, motDePasse) => {
    const rep = await request(app).post('/api/v1/auth/connexion').send({ login, motDePasse });
    expect(rep.status).toBe(401);
    expect(rep.body.code).toBe('IDENTIFIANTS_INVALIDES');
  });

  it('renvoie 400 si le corps est invalide', async () => {
    const rep = await request(app).post('/api/v1/auth/connexion').send({ login: '' });
    expect(rep.status).toBe(400);
    expect(rep.body.code).toBe('DONNEES_INVALIDES');
  });
});

// Limite des essais de connexion (DAT, section 6)

describe('limite de 10 essais de connexion par minute et par adresse IP', () => {
  /** Un essai depuis une adresse donnée, lue dans X-Forwarded-For comme derrière nginx. */
  const essayer = (ip: string, motDePasse: string) =>
    request(app)
      .post('/api/v1/auth/connexion')
      .set('X-Forwarded-For', ip)
      .send({ login: 'commercial', motDePasse });

  async function epuiserLesEssais(ip: string): Promise<void> {
    for (let essai = 1; essai <= 10; essai++) {
      expect((await essayer(ip, 'faux')).status, `essai ${essai}`).toBe(401);
    }
  }

  it('refuse le 11e essai (429), même avec le bon mot de passe', async () => {
    await epuiserLesEssais('203.0.113.1');
    const rep = await essayer('203.0.113.1', MOT_DE_PASSE);
    expect(rep.status).toBe(429);
    expect(rep.body.code).toBe('TROP_DE_TENTATIVES');
    expect(rep.headers['set-cookie']).toBeUndefined();
  });

  it('ne bloque pas une autre adresse IP', async () => {
    await epuiserLesEssais('203.0.113.2');
    expect((await essayer('203.0.113.2', MOT_DE_PASSE)).status).toBe(429);
    expect((await essayer('203.0.113.3', MOT_DE_PASSE)).status).toBe(200);
  });

  it('accepte de nouveau les essais après une minute', async () => {
    await epuiserLesEssais('203.0.113.4');
    expect((await essayer('203.0.113.4', MOT_DE_PASSE)).status).toBe(429);
    avancerDe(61);
    expect((await essayer('203.0.113.4', MOT_DE_PASSE)).status).toBe(200);
  });
});

// Déconnexion

describe('POST /api/v1/auth/deconnexion', () => {
  it('efface le cookie (204)', async () => {
    const rep = await request(app)
      .post('/api/v1/auth/deconnexion')
      .set('Cookie', await cookiePour('commercial'));
    expect(rep.status).toBe(204);
    expect(String(rep.headers['set-cookie'])).toMatch(/^jeton=;.*Expires=Thu, 01 Jan 1970/);
  });
});

// Profil du compte connecté

describe('GET /api/v1/auth/moi', () => {
  it('renvoie 401 sans cookie', async () => {
    const rep = await request(app).get('/api/v1/auth/moi');
    expect(rep.status).toBe(401);
  });

  it('renvoie le profil avec un cookie valide', async () => {
    const rep = await request(app)
      .get('/api/v1/auth/moi')
      .set('Cookie', await cookiePour('tresorier'));
    expect(rep.status).toBe(200);
    expect(rep.body).toEqual({ id: 2, login: 'tresorier', niveau: 1, tresorier: true });
  });

  it('accepte le jeton jusqu’à la fin de sa durée, puis renvoie 401 JETON_EXPIRE', async () => {
    const cookie = await cookiePour('commercial');
    const moi = () => request(app).get('/api/v1/auth/moi').set('Cookie', cookie);

    avancerDe(DUREE_JETON_HEURES * 3600 - 60);
    expect((await moi()).status).toBe(200);

    avancerDe(61);
    const rep = await moi();
    expect(rep.status).toBe(401);
    expect(rep.body.code).toBe('JETON_EXPIRE');
  });
});

// Droits

describe('exigerNiveau et exigerRole', () => {
  // Petite application avec deux routes protégées, pour tester les intergiciels seuls.
  const appDroits = express();
  appDroits.use(cookieParser());
  const authentifier = creerAuthentifier(authService, depotProfil);
  appDroits.get('/commercial', authentifier, exigerNiveau(4), (_req, res) => {
    res.sendStatus(200);
  });
  appDroits.get('/tresorier', authentifier, exigerRole('tresorier'), (_req, res) => {
    res.sendStatus(200);
  });
  appDroits.use(gestionErreurs);

  it('accepte un niveau suffisant, refuse un niveau trop bas (403)', async () => {
    expect(
      (
        await request(appDroits)
          .get('/commercial')
          .set('Cookie', await cookiePour('commercial'))
      ).status,
    ).toBe(200);
    expect(
      (
        await request(appDroits)
          .get('/commercial')
          .set('Cookie', await cookiePour('tresorier'))
      ).status,
    ).toBe(403);
  });

  it('réserve les routes du trésorier au trésorier', async () => {
    expect(
      (
        await request(appDroits)
          .get('/tresorier')
          .set('Cookie', await cookiePour('tresorier'))
      ).status,
    ).toBe(200);
    expect(
      (
        await request(appDroits)
          .get('/tresorier')
          .set('Cookie', await cookiePour('commercial'))
      ).status,
    ).toBe(403);
  });

  it('refuse un jeton falsifié (401)', async () => {
    const rep = await request(appDroits).get('/commercial').set('Cookie', 'jeton=faux.jeton.signe');
    expect(rep.status).toBe(401);
    expect(rep.body.code).toBe('JETON_INVALIDE');
  });

  it('refuse un jeton bien signé mais sans niveau (401)', async () => {
    // Sans cette vérification, un niveau manquant passerait exigerNiveau (undefined < 4 vaut false).
    const jetonSansNiveau = jwt.sign({ id: 1, login: 'commercial' }, SECRET, {
      algorithm: 'HS256',
    });
    const rep = await request(appDroits)
      .get('/commercial')
      .set('Cookie', `jeton=${jetonSansNiveau}`);
    expect(rep.status).toBe(401);
    expect(rep.body.code).toBe('JETON_INVALIDE');
  });
});
