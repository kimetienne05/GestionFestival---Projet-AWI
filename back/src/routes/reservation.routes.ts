import { Router, type RequestHandler } from 'express';
import type { creerReservationControleur } from '../controleurs/reservation.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';

/**
 * Routes des réservations (annexe G) : écriture au commercial, lecture à tout compte connecté.
 * Le service choisit la forme de la réponse : complète pour le commercial et le trésorier, publique
 * et limitée aux réservations validées pour les autres (ADR-002).
 */
export function creerReservationRoutes(
  controleur: ReturnType<typeof creerReservationControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();

  routeur.get('/', authentifier, exigerNiveau(1), controleur.lister);
  routeur.post('/', authentifier, exigerNiveau(4), controleur.creer);
  routeur.get('/:id', authentifier, exigerNiveau(1), controleur.trouver);
  routeur.put('/:id', authentifier, exigerNiveau(4), controleur.modifier);
  routeur.patch('/:id/statut', authentifier, exigerNiveau(4), controleur.changerStatut);
  routeur.patch('/:id/validation', authentifier, exigerNiveau(4), controleur.valider);
  routeur.patch('/:id/annulation', authentifier, exigerNiveau(4), controleur.annuler);

  return routeur;
}
