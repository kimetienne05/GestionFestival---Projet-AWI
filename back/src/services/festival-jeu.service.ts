import type { FestivalDepot } from '../depots/festival.depot.js';
import type { FestivalJeuDepot } from '../depots/festival-jeu.depot.js';
import { ErreurIntrouvable } from '../erreurs.js';
import type { JeuFestival, RechercheJeuxFestival } from '../types/festival-jeu.types.js';

/** Jeux d'un festival (BF20) ; ne connaît rien de HTTP (ADR-005). */
export function creerFestivalJeuService(festivals: FestivalDepot, jeux: FestivalJeuDepot) {
  return {
    async lister(
      festivalId: number,
      recherche: RechercheJeuxFestival,
    ): Promise<{ elements: JeuFestival[]; total: number }> {
      if (!(await festivals.trouverParId(festivalId))) {
        throw new ErreurIntrouvable('Festival introuvable');
      }
      const [elements, total] = await Promise.all([
        jeux.listerParFestival(festivalId, recherche),
        jeux.compterParFestival(festivalId),
      ]);
      return { elements, total };
    },
  };
}

export type FestivalJeuService = ReturnType<typeof creerFestivalJeuService>;