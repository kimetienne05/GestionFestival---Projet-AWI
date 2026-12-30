import { Router, type RequestHandler } from 'express';
import type { creerJeuControleur } from '../controleurs/jeu.controleur.js';
import { exigerNiveau } from '../middlewares/droits.js';

type JeuControleur = ReturnType<typeof creerJeuControleur>;

/** Routes des jeux : lecture dès le niveau 1, écriture au gestionnaire de jeux (annexes C et G). */
export function creerJeuRoutes(controleur: JeuControleur, authentifier: RequestHandler): Router {
  const routeur = Router();
  const lecture = [authentifier, exigerNiveau(1)];
  const ecriture = [authentifier, exigerNiveau(2)];

  routeur.get('/', lecture, controleur.lister);
  routeur.post('/', ecriture, controleur.creer);
  routeur.get('/:id', lecture, controleur.trouver);
  routeur.put('/:id', ecriture, controleur.modifier);
  routeur.delete('/:id', ecriture, controleur.supprimer);

  return routeur;
}

/** GET /types-jeu (annexe G). */
export function creerTypeJeuRoutes(
  controleur: JeuControleur,
  authentifier: RequestHandler,
): Router {
  const routeur = Router();
  routeur.get('/', authentifier, exigerNiveau(1), controleur.listerTypes);
  return routeur;
}
