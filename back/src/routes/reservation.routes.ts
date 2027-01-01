import { Router, type RequestHandler } from 'express';
import type { creerReservationControleur } from '../controleurs/reservation.controleur.js';
import { exigerNiveau, exigerNiveauOuTresorier } from '../middlewares/droits.js';

/**
 * Routes des réservations (annexe G) : écriture au commercial, lecture au commercial et au trésorier.
 * La forme publique, pour les autres niveaux après validation, arrive avec #56 (ADR-002) :
 * en attendant, ils reçoivent un 403 et ne voient aucune information commerciale.
 */
export function creerReservationRoutes(
  controleur: ReturnType<typeof creerReservationControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();

  routeur.get('/', authentifier, exigerNiveauOuTresorier(4), controleur.lister);
  routeur.post('/', authentifier, exigerNiveau(4), controleur.creer);
  routeur.get('/:id', authentifier, exigerNiveauOuTresorier(4), controleur.trouver);
  routeur.put('/:id', authentifier, exigerNiveau(4), controleur.modifier);
  routeur.patch('/:id/statut', authentifier, exigerNiveau(4), controleur.changerStatut);

  return routeur;
}
