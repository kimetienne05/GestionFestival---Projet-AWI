import { Router, type RequestHandler } from 'express';
import type { creerFactureControleur } from '../controleurs/facture.controleur.js';
import { exigerNiveauOuTresorier, exigerRole } from '../middlewares/droits.js';

/**
 * Factures d'une réservation (annexe G), montées sur /reservations/:id/factures.
 * Lecture par le commercial et le trésorier ; création par le trésorier seul, quel que soit le
 * niveau du compte (annexe C, ADR-003).
 *
 * À ajouter dès que !29 est fusionnée : exigerAuthentificationRecente sur la création (ADR-006).
 */
export function creerFactureReservationRoutes(
  controleur: ReturnType<typeof creerFactureControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router({ mergeParams: true }); // pour lire :id, défini dans app.ts

  routeur.get('/', authentifier, exigerNiveauOuTresorier(4), controleur.lister);
  routeur.post('/', authentifier, exigerRole('tresorier'), controleur.creer);

  return routeur;
}

/**
 * Actions sur une facture (annexe G), montées sur /factures : trésorier seul.
 * À ajouter dès que !29 est fusionnée : exigerAuthentificationRecente (ADR-006).
 */
export function creerFactureRoutes(
  controleur: ReturnType<typeof creerFactureControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();

  routeur.patch('/:id/annulation', authentifier, exigerRole('tresorier'), controleur.annuler);
  routeur.patch('/:id/remboursement', authentifier, exigerRole('tresorier'), controleur.rembourser);

  return routeur;
}
