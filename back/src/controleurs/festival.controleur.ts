import type { Request, Response } from 'express';
import { ErreurMetier } from '../erreurs.js';
import type { FestivalService } from '../services/festival.service.js';
import type { Pagination } from '../types/festival.types.js';

const TAILLE_PAR_DEFAUT = 25;
const TAILLE_MAX = 100;

/** Lit un entier positif dans la chaîne de requête ; absent : valeur par défaut. */
function lireEntier(valeur: unknown, nom: string, defaut: number, max: number): number {
  if (valeur === undefined) return defaut;
  const n = typeof valeur === 'string' && /^\d+$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw new ErreurMetier(400, 'DONNEES_INVALIDES', `Le paramètre « ${nom} » doit être un entier entre 1 et ${max}`);
  }
  return n;
}

/** Valide ?page et ?taille (DAT, tableau 3). */
export function lirePagination(query: Request['query']): Pagination {
  return {
    page: lireEntier(query['page'], 'page', 1, 100_000),
    taille: lireEntier(query['taille'], 'taille', TAILLE_PAR_DEFAUT, TAILLE_MAX),
  };
}

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
export function creerFestivalControleur(service: FestivalService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.listerPublic(lirePagination(req.query)));
    },
  };
}
