import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { creerContactControleur } from './controleurs/contact.controleur.js';
import { creerFestivalControleur } from './controleurs/festival.controleur.js';
import { creerContactDepot } from './depots/contact.depot.js';
import { creerFestivalDepot } from './depots/festival.depot.js';
import { creerContactRoutes } from './routes/contact.routes.js';
import { creerFestivalRoutes } from './routes/festival.routes.js';
import { creerContactService } from './services/contact.service.js';
import { creerFestivalService } from './services/festival.service.js';
import { creerZonePlanControleur } from './controleurs/zone-plan.controleur.js';
import { creerZonePlanDepot } from './depots/zone-plan.depot.js';
import { creerZonePlanRoutes } from './routes/zone-plan.routes.js';
import { creerZonePlanService } from './services/zone-plan.service.js';
import { creerStructureControleur } from './controleurs/structure.controleur.js';
import { creerStructureDepot } from './depots/structure.depot.js';
import { creerStructureRoutes } from './routes/structure.routes.js';
import { creerStructureService } from './services/structure.service.js';
import type pg from 'pg';
import { avecTransaction, type Transactionneur } from './db/transaction.js';
import { creerUtilisateurControleur } from './controleurs/utilisateur.controleur.js';
import { creerUtilisateurService } from './services/utilisateur.service.js';
import { creerUtilisateurRoutes } from './routes/utilisateur.routes.js';
import helmet from 'helmet';
<<<<<<< HEAD
import { creerJeuControleur } from './controleurs/jeu.controleur.js';
import { creerJeuDepot } from './depots/jeu.depot.js';
import { creerJeuRoutes, creerTypeJeuRoutes } from './routes/jeu.routes.js';
import { creerJeuService } from './services/jeu.service.js';
=======
import { creerFactureControleur } from './controleurs/facture.controleur.js';
import { creerFactureDepot } from './depots/facture.depot.js';
import { creerFactureReservationRoutes, creerFactureRoutes } from './routes/facture.routes.js';
import { creerFactureService } from './services/facture.service.js';
import { creerReservationControleur } from './controleurs/reservation.controleur.js';
import { creerReservationDepot } from './depots/reservation.depot.js';
import { creerReservationRoutes } from './routes/reservation.routes.js';
import { creerAnnulationReservationService } from './services/annulation-reservation.service.js';
import { creerReservationService } from './services/reservation.service.js';
>>>>>>> b00a1d65ad97fc45b39d1a2e8d5f2ee2239f960e

/** Le helmet ajoute automatiquement des en-têtes HTTP de sécurité à chaque réponse de l’API.
 * Ces en-têtes ne bloquent rien eux-mêmes : ce sont des consignes données au navigateur, qui les applique pour se protéger
 * contre certaines attaques.
 */

import { creerAuthControleur } from './controleurs/auth.controleur.js';
import type { Executeur } from './db/pool.js';
import { creerUtilisateurDepot } from './depots/utilisateur.depot.js';
import { creerAuthentifier, creerAuthentifierSiPossible } from './middlewares/authentifier.js';
import { gestionErreurs } from './middlewares/gestion-erreurs.js';
import { creerAuthRoutes } from './routes/auth.routes.js';
import { creerSanteRoutes } from './routes/sante.routes.js';
import { creerAuthService, type AuthService } from './services/auth.service.js';

/** Ce dont l'application a besoin pour être construite (fourni par serveur.ts, ou par les tests). */

export interface DependancesApp {
  db: Executeur; // connexion à PostgreSQL
  secretJwt: string; // clé de signature des jetons (variable JWT_SECRET)
  cookieSecurise: boolean; // cookie envoyé seulement en HTTPS (vrai en production)
  authService?: AuthService; // facultatif : les tests fournissent un faux service, sans base
  transaction?: Transactionneur; // facultatif : par défaut, une transaction sur le pool (les tests en fournissent une)
}

/**
 * Construit l'application Express.
 * Ce fichier ne contient aucune logique : il branche les couches entre elles
 * (dépôt → service → contrôleur → routes) et fixe l'ordre des intergiciels.
 * Il ne démarre pas le serveur : c'est le rôle de serveur.ts, ce qui permet aux tests
 * d'utiliser l'application sans ouvrir de port.
 */

export function creerApp({
  db,
  secretJwt,
  cookieSecurise,
  authService,
  transaction,
}: DependancesApp): Express {
  const app = express();

  // Derrière nginx : lire la vraie adresse IP du client (utile à la limitation des connexions à 10).

  app.set('trust proxy', 1);

  // En-têtes HTTP de sécurité usuels (DAT, section 6).

  app.use(helmet());

  // Lit le corps JSON des requêtes ; transforme le JSON en req.body

  app.use(express.json());

  // Lit les cookies, dont celui qui contient le jeton.

  app.use(cookieParser());

  /** Assemblage des couches de l'authentification */
  const utilisateurDepot = creerUtilisateurDepot(db);
  const service = authService ?? creerAuthService(utilisateurDepot, secretJwt);

  // Intergiciel à placer devant toute route réservée aux comptes connectés.

  const authentifier = creerAuthentifier(service, utilisateurDepot);
  const authentifierSiPossible = creerAuthentifierSiPossible(service, utilisateurDepot);
  /** Les routes */

  app.use('/api/v1/sante', creerSanteRoutes(db));
  app.use(
    '/api/v1/auth',
    creerAuthRoutes(creerAuthControleur(service, cookieSecurise), authentifier),
  );

  // Transaction utilisée par les services qui écrivent dans plusieurs tables (ADR-008).

  const transactionParDefaut: Transactionneur =
    transaction ?? ((travail) => avecTransaction(db as pg.Pool, travail));

  // Assemblage des couches de gestion des utilisateurs

  const utilisateurService = creerUtilisateurService(utilisateurDepot, transactionParDefaut);

  const utilisateurControleur = creerUtilisateurControleur(utilisateurService);

  app.use('/api/v1/utilisateurs', creerUtilisateurRoutes(utilisateurControleur, authentifier));

  // Festivals : liste publique (BF12) ; création réservée à l'administrateur (annexe G).

  app.use(
    '/api/v1/festivals',
    creerFestivalRoutes(
      creerFestivalControleur(creerFestivalService(creerFestivalDepot(db), transactionParDefaut)),
      authentifier,
      authentifierSiPossible,
    ),
    // Zones du plan (BF3) : lecture publique, écriture par l'administrateur (annexe G).
    creerZonePlanRoutes(
      creerZonePlanControleur(
        creerZonePlanService(creerFestivalDepot(db), creerZonePlanDepot(db), transactionParDefaut),
      ),
      authentifier,
      authentifierSiPossible,
    ),
  );

  // Catalogue de jeux (BF6) : lecture dès le niveau membre, écriture au gestionnaire de jeux.

  const jeuControleur = creerJeuControleur(creerJeuService(creerJeuDepot(db)));

  app.use('/api/v1/jeux', creerJeuRoutes(jeuControleur, authentifier));
  app.use('/api/v1/types-jeu', creerTypeJeuRoutes(jeuControleur, authentifier));
  // Structures (annexe G) : lecture membre, écriture commercial.

  app.use(
    '/api/v1/structures',
    creerStructureRoutes(
      creerStructureControleur(creerStructureService(creerStructureDepot(db))),
      authentifier,
    ),
  );

  // Contacts d'une structure (BF5) : commercial, et trésorier en lecture (annexe C).

  app.use(
    '/api/v1/structures/:id/contacts',
    creerContactRoutes(
      creerContactControleur(creerContactService(creerContactDepot(db))),
      authentifier,
    ),
  );

  // Réservations (BF7) : commercial, et trésorier en lecture (annexe C).

  app.use(
    '/api/v1/reservations',
    creerReservationRoutes(
      creerReservationControleur(
        creerReservationService(creerReservationDepot(db), transactionParDefaut),
        creerAnnulationReservationService(transactionParDefaut),
      ),
      authentifier,
    ),
  );

  // Factures et avoirs (BF10, BF11) : écriture par le trésorier, lecture aussi au commercial.

  const factures = creerFactureControleur(
    creerFactureService(creerFactureDepot(db), transactionParDefaut),
  );
  app.use(
    '/api/v1/reservations/:id/factures',
    creerFactureReservationRoutes(factures, authentifier),
  );
  app.use('/api/v1/factures', creerFactureRoutes(factures, authentifier));

  // Aucune route n'a répondu : 404 au format JSON de l'API.

  app.use((_req, res) => {
    res.status(404).json({ code: 'INTROUVABLE', message: 'Route inconnue' });
  });

  // Toute erreur levée plus haut arrive ici et devient une réponse JSON (400, 401, 403, 500…).
  app.use(gestionErreurs);

  return app;
}
