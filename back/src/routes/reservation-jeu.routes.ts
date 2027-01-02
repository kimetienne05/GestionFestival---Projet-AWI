import { Router, type RequestHandler } from 'express';
import type { creerReservationJeuControleur } from '../controleurs/reservation-jeu.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';

/** Jeux d'une réservation (annexe G) : lecture membre, écriture gestionnaire de plan. */
export function creerReservationJeuRoutes(
  controleur: ReturnType<typeof creerReservationJeuControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();

  routeur.get('/:id/jeux', authentifier, exigerNiveau(1), controleur.lister);
  routeur.put('/:id/jeux', authentifier, exigerNiveau(3), controleur.remplacer);

  return routeur;
}
