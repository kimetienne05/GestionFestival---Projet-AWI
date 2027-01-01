import { Router, type RequestHandler } from 'express';
import type { creerAuthControleur } from '../controleurs/auth.controleur.js';
import { limiteConnexion } from '../middlewares/limite-connexion.js';

/** Routes d'authentification : URL, méthode et rate-limit. */

export function creerAuthRoutes(
  controleur: ReturnType<typeof creerAuthControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();

  routeur.post('/connexion', limiteConnexion, controleur.connexion);
  routeur.post('/deconnexion', controleur.deconnexion);
  routeur.get('/moi', authentifier, controleur.moi);
  routeur.post('/confirmation', limiteConnexion, authentifier, controleur.confirmation);

  // Tout compte change son propre mot de passe ; mêmes essais limités que la connexion, car l'actuel est vérifié.
  routeur.patch('/moi/mot-de-passe', authentifier, limiteConnexion, controleur.changerMotDePasse);

  return routeur;
}
