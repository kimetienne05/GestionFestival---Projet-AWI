export interface TypeJeu {
  id: number;
  libelle: string;
}

/** Éditeur ou distributeur d'un jeu : seuls l'identifiant et le nom sont renvoyés. */
export interface StructureDuJeu {
  id: number;
  nom: string;
}

export interface Jeu {
  id: number;
  nom: string;
  auteurs: string | null;
  editeur: StructureDuJeu;
  distributeur: StructureDuJeu | null;
  type: TypeJeu | null;
  ageMin: number | null;
  ageMax: number | null;
  nbJoueursMin: number | null;
  nbJoueursMax: number | null;
}

/** Corps de POST /jeux et de PUT /jeux/:id. */
export interface JeuSaisi {
  nom: string;
  auteurs: string | null;
  editeurId: number;
  distributeurId: number | null;
  typeJeuId: number | null;
  ageMin: number | null;
  ageMax: number | null;
  nbJoueursMin: number | null;
  nbJoueursMax: number | null;
}

export type TriJeu = 'nom' | 'type' | 'age';
export type Ordre = 'asc' | 'desc';

export interface FiltreJeux {
  page: number;
  taille: number;
  tri: TriJeu;
  ordre: Ordre;
  editeurId: number | null;
}
