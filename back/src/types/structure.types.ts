/**
 * Structures (DAT, annexe G ; table structure, ADR-011). Les contacts ont leur propre module.
 * Une même structure peut cumuler plusieurs rôles : éditeur, distributeur, exposant.
 * JSON en camelCase (DAT, tableau 3).
 */

/** Rôle d'une structure, pour le filtre ?role= de GET /structures. */
export type RoleStructure = 'editeur' | 'distributeur' | 'exposant';

export const ROLES_STRUCTURE: readonly RoleStructure[] = ['editeur', 'distributeur', 'exposant'];

/** Colonnes de tri de GET /structures (?tri=). */
export type TriStructure = 'nom' | 'ville';

export interface Structure {
  id: number;
  nom: string;
  email: string | null;
  telephone: string | null;
  adresse: string | null;
  ville: string | null;
  pays: string | null;
  logoUrl: string | null;
  estEditeur: boolean;
  estDistributeur: boolean;
  estExposant: boolean;
  estAssociation: boolean; // une seule structure : l'association elle-même
  clientDouteux: boolean; // posé quand un chèque est refusé (Q9) : pas modifiable par ces routes
}

/** Structure lue par l'API : `clientDouteux` est absent si le compte n'a pas le droit de le voir. */
export type StructureLue = Omit<Structure, 'clientDouteux'> & { clientDouteux?: boolean };

/** Structure créée ou remplacée (POST /structures, PUT /structures/:id, commercial). */
export type StructureSaisie = Omit<Structure, 'id' | 'estAssociation' | 'clientDouteux'>;

/** Filtres, tri et pagination de GET /structures (DAT, tableau 3). */
export interface RechercheStructures {
  roles: RoleStructure[]; // vide : tous les rôles ; sinon, les structures qui ont l'un d'eux
  recherche: string | null; // dans le nom, la ville et le pays, sans tenir compte de la casse
  tri: TriStructure;
  croissant: boolean;
  page: number;
  taille: number;
}
