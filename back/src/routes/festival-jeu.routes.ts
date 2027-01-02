import { Router, type RequestHandler } from 'express';
import type { creerFestivalJeuControleur } from '../controleurs/festival-jeu.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';

/** Jeux d'un festival (annexe G) : lecture à partir du membre. */
export function creerFestivalJeuRoutes(
  controleur: ReturnType<typeof creerFestivalJeuControleur>,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();

  routeur.get('/:id/jeux', authentifier, exigerNiveau(1), controleur.lister);

  return routeur;
}