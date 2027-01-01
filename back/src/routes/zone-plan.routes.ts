import { Router, type RequestHandler } from 'express';
import type { creerZonePlanControleur } from '../controleurs/zone-plan.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';

/** Zones du plan d'un festival (annexe G) : lecture publique, écriture par l'administrateur (annexe C). */
export function creerZonePlanRoutes(
  controleur: ReturnType<typeof creerZonePlanControleur>,
  authentifier: RequestHandler,
  authentifierSiPossible: RequestHandler,
): Router {
  const routeur = Router();
  const admin = [authentifier, exigerNiveau(5)];

  routeur.get('/:id/zones-plan', authentifierSiPossible, controleur.lister);
  routeur.post('/:id/zones-plan', admin, controleur.ajouter);
  routeur.put('/:id/zones-plan/:zoneId', admin, controleur.modifier);
  routeur.delete('/:id/zones-plan/:zoneId', admin, controleur.supprimer);

  return routeur;
}
