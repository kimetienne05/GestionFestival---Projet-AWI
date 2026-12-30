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

  // Authentification et vérification des droits pour toutes les routes.
  routeur.use(authentifier, actualiserCompte, exigerNiveau(5));

  // Liste des comptes.
  routeur.get('/', controleur.lister);

  // Détail d'un compte.
  routeur.get('/:id', controleur.trouver);

  // Création d'un compte (authentification récente obligatoire).
  routeur.post('/', exigerAuthentificationRecente, controleur.creer);

  // Modification d'un compte.
  routeur.put('/:id', exigerAuthentificationRecente, controleur.modifier);
  
  // Réinitialisation du mot de passe d'un compte par un administrateur.
  routeur.patch('/:id/mot-de-passe', controleur.reinitialiserMotDePasse);

  // Désactivation d'un compte.
  routeur.patch(
    '/:id/desactivation',
    exigerAuthentificationRecente,
    controleur.desactiver,
  );
  // Réactivation d'un compte.
  routeur.patch('/:id/activation',exigerAuthentificationRecente, controleur.activer);

  // Suppression définitive d'un compte.
  routeur.delete('/:id', exigerAuthentificationRecente, controleur.supprimer);

  return routeur;
}