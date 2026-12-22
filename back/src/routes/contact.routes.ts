import { Router, type RequestHandler } from 'express';
import type { creerContactControleur } from '../controleurs/contact.controleur.js';
import { exigerNiveau, exigerNiveauOuTresorier } from '../middlewares/droits.js';

/**
 * Contacts d'une structure (annexe G), montés sur /structures/:id/contacts.
 * Données personnelles (annexe C) : lecture par le commercial et le trésorier, écriture par le commercial.
 */
export function creerContactRoutes(
  controleur: ReturnType<typeof creerContactControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router({ mergeParams: true }); // pour lire :id, défini dans app.ts

  routeur.get('/', authentifier, exigerNiveauOuTresorier(4), controleur.lister);
  routeur.post('/', authentifier, exigerNiveau(4), controleur.ajouter);
  routeur.put('/:contactId', authentifier, exigerNiveau(4), controleur.modifier);
  routeur.delete('/:contactId', authentifier, exigerNiveau(4), controleur.supprimer);

  return routeur;
}
