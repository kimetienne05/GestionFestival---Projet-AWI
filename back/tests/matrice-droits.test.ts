/**
 * Matrice des droits rôle × route (DAT, annexe C, tableau 7 ; ADR-001, ADR-013).
 *
 * Chaque route de l'API est appelée par chaque rôle : 401 pour le visiteur et 403 pour un compte
 * sans les droits, sinon la requête passe les contrôles d'accès.
 *
 * Nouvelle route : l'ajouter à MATRICE. Le dernier bloc de tests échoue si elle n'y est pas.
 * Ne jamais élargir une ligne pour « faire passer » le pipeline : la matrice du DAT fait référence.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import express, { type Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { creerApp } from '../src/app.js';
import type { Executeur } from '../src/db/pool.js';
import { creerUtilisateurDepot } from '../src/depots/utilisateur.depot.js';
import { creerAuthService } from '../src/services/auth.service.js';

// Rôles

/** Comptes de test ; le visiteur n'en a pas. Le trésorier est un indicateur, porté ici par un membre. */
const COMPTES = {
  membre: { niveau: 1, estTresorier: false },
  jeux: { niveau: 2, estTresorier: false },
  plan: { niveau: 3, estTresorier: false },
  commercial: { niveau: 4, estTresorier: false },
  admin: { niveau: 5, estTresorier: false },
  tresorier: { niveau: 1, estTresorier: true },
} as const;

type Role = 'visiteur' | keyof typeof COMPTES;

const CONNECTES = Object.keys(COMPTES) as (keyof typeof COMPTES)[];
const ROLES: Role[] = ['visiteur', ...CONNECTES];

// Matrice

const PUBLIC: readonly Role[] = ROLES;
const TOUT_COMPTE: readonly Role[] = CONNECTES;
const JEUX: readonly Role[] = ['jeux', 'plan', 'commercial', 'admin'];
const ADMIN: readonly Role[] = ['admin'];
const COMMERCIAL: readonly Role[] = ['commercial', 'admin'];
const TRESORIER: readonly Role[] = ['tresorier'];
const COMMERCIAL_OU_TRESORIER: readonly Role[] = [...COMMERCIAL, 'tresorier'];

type Methode = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * Route, telle qu'elle est déclarée dans l'application, et rôles autorisés.
 * Les requêtes partent sans corps et avec des identifiants qui n'existent pas : un rôle autorisé
 * reçoit 400 ou 404 sur une écriture, et rien n'est modifié.
 */
const MATRICE: readonly (readonly [Methode, string, readonly Role[]])[] = [
  ['get', '/api/v1/sante', PUBLIC],

  ['post', '/api/v1/auth/connexion', PUBLIC],
  ['post', '/api/v1/auth/deconnexion', PUBLIC],
  ['get', '/api/v1/auth/moi', TOUT_COMPTE],
  ['patch', '/api/v1/auth/moi/mot-de-passe', TOUT_COMPTE],

  // Festivals et zones tarifaires : lecture publique (annexe G), écriture par l'administrateur.
  ['get', '/api/v1/festivals', PUBLIC],
  ['post', '/api/v1/festivals', ADMIN],
  ['get', '/api/v1/festivals/:id', PUBLIC],
  ['put', '/api/v1/festivals/:id', ADMIN],
  ['patch', '/api/v1/festivals/:id/archivage', ADMIN],
  ['delete', '/api/v1/festivals/:id', ADMIN],
  ['get', '/api/v1/festivals/:id/zones-tarifaires', PUBLIC],
  ['post', '/api/v1/festivals/:id/zones-tarifaires', ADMIN],
  ['put', '/api/v1/festivals/:id/zones-tarifaires/:zoneId', ADMIN],
  ['delete', '/api/v1/festivals/:id/zones-tarifaires/:zoneId', ADMIN],

  // Zones du plan : lecture publique, écriture par l'administrateur.
  ['get', '/api/v1/festivals/:id/zones-plan', PUBLIC],
  ['post', '/api/v1/festivals/:id/zones-plan', ADMIN],
  ['put', '/api/v1/festivals/:id/zones-plan/:zoneId', ADMIN],
  ['delete', '/api/v1/festivals/:id/zones-plan/:zoneId', ADMIN],

  // Structures : lecture par tout compte, écriture par le commercial.
  ['get', '/api/v1/structures', TOUT_COMPTE],
  ['post', '/api/v1/structures', COMMERCIAL],
  ['get', '/api/v1/structures/:id', TOUT_COMPTE],
  ['put', '/api/v1/structures/:id', COMMERCIAL],
  ['delete', '/api/v1/structures/:id', COMMERCIAL],

  // Contacts d'une structure : lecture par le commercial et le trésorier, écriture par le commercial.
  ['get', '/api/v1/structures/:id/contacts', COMMERCIAL_OU_TRESORIER],
  ['post', '/api/v1/structures/:id/contacts', COMMERCIAL],
  ['put', '/api/v1/structures/:id/contacts/:contactId', COMMERCIAL],
  ['delete', '/api/v1/structures/:id/contacts/:contactId', COMMERCIAL],

  // Réservations : lecture par tout compte, sous une forme publique sans information commerciale pour
  // les rôles inférieurs (ADR-002, reservation-publique.test.ts) ; écriture par le commercial.
  ['get', '/api/v1/reservations', TOUT_COMPTE],
  ['post', '/api/v1/reservations', COMMERCIAL],
  ['get', '/api/v1/reservations/:id', TOUT_COMPTE],
  ['put', '/api/v1/reservations/:id', COMMERCIAL],
  ['patch', '/api/v1/reservations/:id/statut', COMMERCIAL],
  ['patch', '/api/v1/reservations/:id/validation', COMMERCIAL],
  ['patch', '/api/v1/reservations/:id/annulation', COMMERCIAL],

  // Factures : lecture par le commercial et le trésorier, écriture par le trésorier seul (ADR-003).
  ['get', '/api/v1/reservations/:id/factures', COMMERCIAL_OU_TRESORIER],
  ['post', '/api/v1/reservations/:id/factures', TRESORIER],
  ['patch', '/api/v1/factures/:id/annulation', TRESORIER],
  ['patch', '/api/v1/factures/:id/remboursement', TRESORIER],

  // Catalogue des jeux
  ['get', '/api/v1/jeux', TOUT_COMPTE],
  ['get', '/api/v1/jeux/:id', TOUT_COMPTE],
  ['post', '/api/v1/jeux', JEUX],
  ['put', '/api/v1/jeux/:id', JEUX],
  ['delete', '/api/v1/jeux/:id', JEUX],
  ['get', '/api/v1/types-jeu', TOUT_COMPTE],

  // Confirmation de l'authentification
  ['post', '/api/v1/auth/confirmation', TOUT_COMPTE],

  // Gestion des comptes utilisateurs
  ['get', '/api/v1/utilisateurs', ADMIN],
  ['get', '/api/v1/utilisateurs/:id', ADMIN],
  ['post', '/api/v1/utilisateurs', ADMIN],
  ['put', '/api/v1/utilisateurs/:id', ADMIN],
  ['patch', '/api/v1/utilisateurs/:id/activation', ADMIN],
  ['patch', '/api/v1/utilisateurs/:id/desactivation', ADMIN],
  ['patch', '/api/v1/utilisateurs/:id/mot-de-passe', ADMIN],
  ['delete', '/api/v1/utilisateurs/:id', ADMIN],
];

// Application, sur un vrai PostgreSQL en mémoire (PGlite)

const SECRET = 'secret-de-test-suffisamment-long-pour-hs256';
const MOT_DE_PASSE = 'mot-de-passe-de-test';
const MIGRATIONS = new URL('../../db/migrations/', import.meta.url);

const base = new PGlite();
const db = base as unknown as Executeur;

// app.use est observé pendant la construction, pour retrouver toutes les routes déclarées.
const utilisations = vi.spyOn(express.application, 'use');
const app = creerApp({
  db,
  secretJwt: SECRET,
  cookieSecurise: false,
  transaction: (travail) => base.transaction((tx) => travail(tx as unknown as Executeur)),
});
const montages = utilisations.mock.calls.map((arguments_) => arguments_ as unknown[]);
utilisations.mockRestore();

const cookies = new Map<Role, string>();

beforeAll(async () => {
  for (const fichier of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await base.exec(readFileSync(new URL(fichier, MIGRATIONS), 'utf8'));
  }
  const hache = bcrypt.hashSync(MOT_DE_PASSE, 4); // coût 4 : tests rapides
  // Jetons demandés au service : par l'API, la limite de connexions par minute bloquerait les tests.
  const service = creerAuthService(creerUtilisateurDepot(db), SECRET);
  for (const role of CONNECTES) {
    const { niveau, estTresorier } = COMPTES[role];
    await base.query(
      `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier) VALUES ($1, $2, $3, $4)`,
      [role, hache, niveau, estTresorier],
    );
    cookies.set(role, `jeton=${(await service.connecter(role, MOT_DE_PASSE)).jeton}`);
  }
});

afterAll(async () => {
  await base.close();
});

/** Appelle une route avec un rôle ; chaque paramètre (:id…) est remplacé par un identifiant inconnu. */
async function appeler(methode: Methode, route: string, role: Role) {
  const requete = request(app)[methode](route.replace(/:\w+/g, '999999'));

  // Une adresse IP par rôle pour isoler les tentatives de connexion.
  requete.set('X-Forwarded-For', `192.0.2.${ROLES.indexOf(role) + 1}`);

  const cookie = cookies.get(role);
  if (cookie) requete.set('Cookie', cookie);
  return requete;
}

describe('matrice des droits rôle × route', () => {
  describe.each(MATRICE)('%s %s', (methode, route, autorises) => {
    it.each(ROLES)('%s', async (role) => {
      const { status, body } = await appeler(methode, route, role);

      if (autorises.includes(role)) {
        expect([401, 403, 429], `${role} devrait être autorisé`).not.toContain(status);
        expect(status, 'erreur interne').toBeLessThan(500);
      } else if (role === 'visiteur') {
        expect(status).toBe(401);
      } else {
        expect(status).toBe(403);
        expect(body.code).toBe('DROITS_INSUFFISANTS');
      }
    });
  });
});

// Aucune route oubliée

interface Couche {
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Couche[] };
}

const estRouteur = (valeur: unknown): valeur is { stack: Couche[] } =>
  typeof valeur === 'function' && Array.isArray((valeur as { stack?: unknown }).stack);

/** Routes d'une pile Express, préfixées. Un routeur imbriqué est refusé : son préfixe n'est pas lisible. */
function routesDe(prefixe: string, pile: Couche[]): string[] {
  return pile.flatMap(({ route, handle }) => {
    if (estRouteur(handle))
      throw new Error(`Routeur imbriqué sous ${prefixe} : à monter dans app.ts`);
    if (!route) return [];
    const chemin = prefixe + (route.path === '/' ? '' : route.path);
    return Object.keys(route.methods).map((methode) => `${methode} ${chemin}`);
  });
}

/** Toutes les routes de l'application : routeurs montés par app.use, et routes posées sur app. */
function routesDeclarees(application: Express): string[] {
  const montees = montages.flatMap(([prefixe, ...suite]) =>
    [prefixe, ...suite]
      .filter(estRouteur)
      .flatMap((routeur) => routesDe(typeof prefixe === 'string' ? prefixe : '', routeur.stack)),
  );
  const directes = (application.router as unknown as { stack: Couche[] }).stack.filter(
    (couche) => couche.route,
  );
  return [...montees, ...routesDe('', directes)];
}

describe('couverture de la matrice', () => {
  it('contient toutes les routes de l’API, et aucune qui n’existe plus', () => {
    const dansLaMatrice = MATRICE.map(([methode, route]) => `${methode} ${route}`);
    expect(dansLaMatrice.sort()).toEqual(routesDeclarees(app).sort());
  });
});
