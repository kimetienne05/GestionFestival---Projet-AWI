/** Colonnes de tri de GET /festivals/:id/jeux (?tri=). */
export const TRIS_JEU_FESTIVAL = ['nom', 'auteur', 'editeur', 'zone'] as const;

export type TriJeuFestival = (typeof TRIS_JEU_FESTIVAL)[number];

/** Jeu présenté sur un festival (BF20) : aucune information commerciale (ADR-002). */
export interface JeuFestival {
  id: number; // ligne reservation_jeu : un même jeu peut être présenté par deux exposants
  jeuId: number;
  nom: string;
  auteurs: string | null;
  editeur: { id: number; nom: string };
  zonePlan: { id: number; nom: string } | null; // null : jeu pas encore placé
}

export interface RechercheJeuxFestival {
  tri: TriJeuFestival;
  croissant: boolean;
  page: number;
  taille: number;
}