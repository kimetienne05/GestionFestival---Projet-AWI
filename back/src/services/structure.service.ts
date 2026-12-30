import type { StructureDepot } from '../depots/structure.depot.js';
import { ErreurIntrouvable } from '../erreurs.js';
import type { Liste } from '../types/festival.types.js';
import type { RechercheStructures, Structure, StructureSaisie } from '../types/structure.types.js';

/**
 * Règles métier des structures (BF4, UC3) ; ne connaît rien de HTTP (ADR-005).
 * Les droits (lecture membre, écriture commercial) sont appliqués par les routes, selon l'annexe C.
 */
export function creerStructureService(depot: StructureDepot) {
  /** La structure existe, sinon 404. */
  async function exiger(id: number): Promise<Structure> {
    const structure = await depot.trouverParId(id);
    if (!structure) throw new ErreurIntrouvable('Structure introuvable');
    return structure;
  }

  return {
    async lister(r: RechercheStructures): Promise<Liste<Structure>> {
      const [total, elements] = await Promise.all([depot.compter(r), depot.lister(r)]);
      return { elements, total };
    },

    trouver: exiger,

    creer(s: StructureSaisie): Promise<Structure> {
      return depot.creer(s);
    },

    async modifier(id: number, s: StructureSaisie): Promise<Structure> {
      const structure = await depot.modifier(id, s);
      if (!structure) throw new ErreurIntrouvable('Structure introuvable');
      return structure;
    },

    /** Refusée (409) si des réservations ou des jeux font référence à la structure (annexe G). */
    async supprimer(id: number): Promise<void> {
      if (!(await depot.supprimer(id))) throw new ErreurIntrouvable('Structure introuvable');
    },
  };
}

export type StructureService = ReturnType<typeof creerStructureService>;
