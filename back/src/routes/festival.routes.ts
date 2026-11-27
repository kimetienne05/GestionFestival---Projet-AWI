import { Router, type RequestHandler } from 'express';
import type { creerFestivalControleur } from '../controleurs/festival.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';

/** Routes des festivals : URL, méthode et intergiciels seulement (ADR-005). */
export function creerFestivalRoutes(
  controleur: ReturnType<typeof creerFestivalControleur>,
  authentifier: RequestHandler,
  authentifierSiPossible: RequestHandler,
): Router {
  const routeur = Router();

  // Public : le visiteur sans compte voit aussi la liste (annexe G, Q26).

  routeur.get('/', controleur.lister);

  // Création, avec ou sans copie d'un festival précédent : administrateur seulement (annexe C).

  routeur.post('/', authentifier, exigerNiveau(5), controleur.creer);

  // Zones tarifaires (annexe G) : liste publique, prix visibles d'un compte connecté ;
  // ajout et suppression (refusée si la zone est réservée) par l'administrateur.

  routeur.get('/:id/zones-tarifaires', authentifierSiPossible, controleur.listerZones);
  routeur.post('/:id/zones-tarifaires', authentifier, exigerNiveau(5), controleur.ajouterZone);
  routeur.delete(
    '/:id/zones-tarifaires/:zoneId',
    authentifier,
    exigerNiveau(5),
    controleur.supprimerZone,
  );

  // GET /:id, PUT, DELETE, PUT d'une zone : issues suivantes.

  return routeur;
}
