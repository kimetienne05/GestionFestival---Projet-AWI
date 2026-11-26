import { Router } from 'express';
import type { creerFestivalControleur } from '../controleurs/festival.controleur.js';

/** Routes des festivals : URL, méthode et intergiciels seulement (ADR-005). */
export function creerFestivalRoutes(controleur: ReturnType<typeof creerFestivalControleur>): Router {
  const routeur = Router();
  // Public : le visiteur sans compte voit aussi la liste (annexe G, Q26).
  routeur.get('/', controleur.lister);
  // POST / (création, admin), GET /:id… : issues suivantes.
  return routeur;
}
