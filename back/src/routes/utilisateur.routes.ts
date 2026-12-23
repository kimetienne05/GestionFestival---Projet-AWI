import { Router, type RequestHandler } from 'express';
import type { UtilisateurControleur } from '../controleurs/utilisateur.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';
import { exigerAuthentificationRecente } from '../middlewares/session-sensible.js';

/**
 * Toutes les routes de gestion des comptes
 * sont réservées aux administrateurs.
 */
export function creerUtilisateurRoutes(
  controleur: UtilisateurControleur,
  authentifier: RequestHandler,
  actualiserCompte: RequestHandler,
): Router {
  const routeur = Router();

  /**
   * Ces quatre middlewares s'appliquent
   * à toutes les routes déclarées ensuite.
   */
  routeur.use(authentifier, actualiserCompte, exigerNiveau(5), exigerAuthentificationRecente);

  // Liste des comptes.
  routeur.get('/', controleur.lister);

  // Création d'un compte.
  routeur.post('/', controleur.creer);

  // Détail d'un compte.
  routeur.get('/:id', controleur.trouver);

  // Modification d'un compte.
  routeur.put('/:id', controleur.modifier);

  // Désactivation d'un compte.
  routeur.patch('/:id/desactivation', controleur.desactiver);

  // Suppression définitive d'un compte.
  routeur.delete('/:id', controleur.supprimer);

  return routeur;
}
