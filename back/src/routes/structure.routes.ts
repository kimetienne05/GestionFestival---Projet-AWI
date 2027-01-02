import { Router, type RequestHandler } from 'express';
import type { creerStructureControleur } from '../controleurs/structure.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';

/**
 * Routes des structures (DAT, annexe G) : URL, méthode et droits seulement (ADR-005).
 * Droits (annexe C) : lecture pour tout compte (membre et plus), écriture par le commercial.
 * Les contacts (/structures/:id/contacts) ont leurs propres routes.
 * Le visiteur sans compte n'a accès à rien ici (401).
 */
export function creerStructureRoutes(
  controleur: ReturnType<typeof creerStructureControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();
  const membre = [authentifier, exigerNiveau(1)];
  const commercial = [authentifier, exigerNiveau(4)];

  routeur.get('/', ...membre, controleur.lister);
  routeur.post('/', ...commercial, controleur.creer);

  routeur.get('/:id', ...membre, controleur.trouver);
  routeur.put('/:id', ...commercial, controleur.modifier);
  // Refusée (409) si des réservations ou des jeux font référence à la structure.
  routeur.delete('/:id', ...commercial, controleur.supprimer);

  return routeur;
}
