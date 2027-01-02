import type { StructureDepot } from '../depots/structure.depot.js';
import { ErreurIntrouvable } from '../erreurs.js';
import type { Liste } from '../types/festival.types.js';
import type { UtilisateurConnecte } from '../types/auth.types.js';
import type {
  RechercheStructures,
  Structure,
  StructureLue,
  StructureSaisie,
} from '../types/structure.types.js';

type Lecteur = Pick<UtilisateurConnecte, 'niveau' | 'estTresorier'>;

/**
 * Retire « client douteux » (un chèque refusé) pour qui ne suit ni les exposants ni les paiements :
 * seuls le commercial, l'administrateur et le trésorier le voient, comme les contacts.
 */
function pourLecteur(structure: Structure, lecteur: Lecteur): StructureLue {
  if (lecteur.niveau >= 4 || lecteur.estTresorier) return structure;
  const { clientDouteux: _masque, ...visible } = structure;
  return visible;
}

/**
 * Règles métier des structures (BF4, UC3) ; ne connaît rien de HTTP (ADR-005).
 * Les droits (lecture membre, écriture commercial) sont appliqués par les routes, selon l'annexe C.
 */
export function creerStructureService(depot: StructureDepot) {
  return {
    async lister(r: RechercheStructures, lecteur: Lecteur): Promise<Liste<StructureLue>> {
      const [total, elements] = await Promise.all([depot.compter(r), depot.lister(r)]);
      return { elements: elements.map((s) => pourLecteur(s, lecteur)), total };
    },

    /** La structure existe, sinon 404. */
    async trouver(id: number, lecteur: Lecteur): Promise<StructureLue> {
      const structure = await depot.trouverParId(id);
      if (!structure) throw new ErreurIntrouvable('Structure introuvable');
      return pourLecteur(structure, lecteur);
    },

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
