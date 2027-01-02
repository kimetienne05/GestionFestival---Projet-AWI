import type { Request, Response } from 'express';
import { ErreurMetier } from '../erreurs.js';
import type { FestivalJeuService } from '../services/festival-jeu.service.js';
import {
  TRIS_JEU_FESTIVAL,
  type RechercheJeuxFestival,
  type TriJeuFestival,
} from '../types/festival-jeu.types.js';
import { lireId } from './festival.controleur.js';

const TAILLE_PAR_DEFAUT = 25;
const TAILLE_MAX = 100;

function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

function lireEntier(valeur: unknown, nom: string, defaut: number, max: number): number {
  if (valeur === undefined) return defaut;
  const n = typeof valeur === 'string' && /^\d{1,6}$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw invalide(`Le paramètre « ${nom} » doit être un entier entre 1 et ${max}`);
  }
  return n;
}

/** Lit ?tri=nom|auteur|editeur|zone &ordre=asc|desc &page &taille. */
export function lireRechercheJeuxFestival(query: Request['query']): RechercheJeuxFestival {
  const tri = query['tri'] ?? 'nom';
  if (!TRIS_JEU_FESTIVAL.includes(tri as TriJeuFestival)) {
    throw invalide(`Le paramètre « tri » doit valoir ${TRIS_JEU_FESTIVAL.join(', ')}`);
  }
  const ordre = query['ordre'] ?? 'asc';
  if (ordre !== 'asc' && ordre !== 'desc') {
    throw invalide('Le paramètre « ordre » doit valoir asc ou desc');
  }
  return {
    tri: tri as TriJeuFestival,
    croissant: ordre === 'asc',
    page: lireEntier(query['page'], 'page', 1, 100_000),
    taille: lireEntier(query['taille'], 'taille', TAILLE_PAR_DEFAUT, TAILLE_MAX),
  };
}

export function creerFestivalJeuControleur(service: FestivalJeuService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      const festivalId = lireId(req.params['id']);
      res.status(200).json(await service.lister(festivalId, lireRechercheJeuxFestival(req.query)));
    },
  };
}