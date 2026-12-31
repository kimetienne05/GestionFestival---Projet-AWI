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

  // Public : le visiteur sans compte voit aussi la liste (annexe G, Q26), sans les festivals archivés.

  routeur.get('/', authentifierSiPossible, controleur.lister);

  // Création, avec ou sans copie d'un festival précédent : administrateur seulement (annexe C).

  routeur.post('/', authentifier, exigerNiveau(5), controleur.creer);

  // Détail public (annexe G) : paramètres du festival en plus pour un compte connecté ;
  // modification et suppression (refusée si des réservations existent) par l'administrateur (annexe C).

  routeur.get('/:id', authentifierSiPossible, controleur.trouver);
  routeur.put('/:id', authentifier, exigerNiveau(5), controleur.modifier);
  routeur.delete('/:id', authentifier, exigerNiveau(5), controleur.supprimer);

  // Archivage : simple étiquette, décidée par l'équipe le 27/11/2026 (absente de l'annexe G : DAT à mettre à jour).

  routeur.patch('/:id/archivage', authentifier, exigerNiveau(5), controleur.changerArchivage);

  // Zones tarifaires (annexe G) : liste publique, prix visibles d'un compte connecté ;
  // ajout, modification et suppression (refusée si la zone est réservée) par l'administrateur.

  routeur.get('/:id/zones-tarifaires', authentifierSiPossible, controleur.listerZones);
  routeur.post('/:id/zones-tarifaires', authentifier, exigerNiveau(5), controleur.ajouterZone);
  routeur.put(
    '/:id/zones-tarifaires/:zoneId',
    authentifier,
    exigerNiveau(5),
    controleur.modifierZone,
  );
  routeur.delete(
    '/:id/zones-tarifaires/:zoneId',
    authentifier,
    exigerNiveau(5),
    controleur.supprimerZone,
  );

  return routeur;
}
