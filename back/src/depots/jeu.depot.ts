import type { Executeur } from '../db/pool.js';
import { ErreurConflit } from '../erreurs.js';
import type { FiltreJeux, JeuSaisi, Ordre, TriJeu, TypeJeu } from '../types/jeu.types.js';

/** Un jeu avec le nom de son éditeur, de son distributeur et le libellé de son type. */
export interface LigneJeu {
  id: number;
  nom: string;
  auteurs: string | null;
  editeur_id: number;
  editeur_nom: string;
  distributeur_id: number | null;
  distributeur_nom: string | null;
  type_jeu_id: number | null;
  type_libelle: string | null;
  age_min: number | null;
  age_max: number | null;
  nb_joueurs_min: number | null;
  nb_joueurs_max: number | null;
}

/** Rôles d'une structure, pour vérifier qu'elle peut éditer ou distribuer un jeu. */
export interface RolesStructure {
  est_editeur: boolean;
  est_distributeur: boolean;
}

/** Codes PostgreSQL d'une suppression refusée par une clé étrangère. */
const VIOLATION_RESTRICT = '23001';
const VIOLATION_CLE_ETRANGERE = '23503';

const SELECTION_JEU = `SELECT j.id, j.nom, j.auteurs,
       e.id AS editeur_id, e.nom AS editeur_nom,
       d.id AS distributeur_id, d.nom AS distributeur_nom,
       t.id AS type_jeu_id, t.libelle AS type_libelle,
       j.age_min, j.age_max, j.nb_joueurs_min, j.nb_joueurs_max
  FROM jeu j
  JOIN structure e ON e.id = j.editeur_id
  LEFT JOIN structure d ON d.id = j.distributeur_id
  LEFT JOIN type_jeu t ON t.id = j.type_jeu_id`;

/**
 * Clauses ORDER BY autorisées. Un nom de colonne ne peut pas être un paramètre SQL :
 * on choisit donc parmi ces textes fixes, jamais à partir du texte reçu.
 * Les jeux sans type ou sans âge sont placés à la fin ; j.id rend l'ordre stable.
 */
const TRIS: Record<TriJeu, Record<Ordre, string>> = {
  nom: {
    asc: 'ORDER BY lower(j.nom) ASC, j.id',
    desc: 'ORDER BY lower(j.nom) DESC, j.id',
  },
  type: {
    asc: 'ORDER BY lower(t.libelle) ASC NULLS LAST, lower(j.nom), j.id',
    desc: 'ORDER BY lower(t.libelle) DESC NULLS LAST, lower(j.nom), j.id',
  },
  age: {
    asc: 'ORDER BY j.age_min ASC NULLS LAST, j.age_max ASC NULLS LAST, lower(j.nom), j.id',
    desc: 'ORDER BY j.age_min DESC NULLS LAST, j.age_max DESC NULLS LAST, lower(j.nom), j.id',
  },
};

function valeurs(j: JeuSaisi): unknown[] {
  return [
    j.nom,
    j.auteurs,
    j.editeurId,
    j.distributeurId,
    j.typeJeuId,
    j.ageMin,
    j.ageMax,
    j.nbJoueursMin,
    j.nbJoueursMax,
  ];
}

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerJeuDepot(db: Executeur) {
  return {
    async compter(editeurId: number | null): Promise<number> {
      const res = await db.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM jeu
          WHERE $1::int IS NULL OR editeur_id = $1::int`,
        [editeurId],
      );
      return res.rows[0]?.total ?? 0;
    },

    async lister(f: FiltreJeux): Promise<LigneJeu[]> {
      const res = await db.query<LigneJeu>(
        `${SELECTION_JEU}
          WHERE $1::int IS NULL OR j.editeur_id = $1::int
          ${TRIS[f.tri][f.ordre]}
          LIMIT $2 OFFSET $3`,
        [f.editeurId, f.taille, (f.page - 1) * f.taille],
      );
      return res.rows;
    },

    async trouverParId(id: number): Promise<LigneJeu | null> {
      const res = await db.query<LigneJeu>(`${SELECTION_JEU} WHERE j.id = $1`, [id]);
      return res.rows[0] ?? null;
    },

    async trouverRolesStructure(id: number): Promise<RolesStructure | null> {
      const res = await db.query<RolesStructure>(
        'SELECT est_editeur, est_distributeur FROM structure WHERE id = $1',
        [id],
      );
      return res.rows[0] ?? null;
    },

    async trouverTypeParId(id: number): Promise<TypeJeu | null> {
      const res = await db.query<TypeJeu>('SELECT id, libelle FROM type_jeu WHERE id = $1', [id]);
      return res.rows[0] ?? null;
    },

    async listerTypes(): Promise<TypeJeu[]> {
      const res = await db.query<TypeJeu>(
        'SELECT id, libelle FROM type_jeu ORDER BY lower(libelle), id',
      );
      return res.rows;
    },

    async inserer(j: JeuSaisi): Promise<number> {
      const res = await db.query<{ id: number }>(
        `INSERT INTO jeu (nom, auteurs, editeur_id, distributeur_id, type_jeu_id,
                          age_min, age_max, nb_joueurs_min, nb_joueurs_max)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        valeurs(j),
      );
      return res.rows[0]!.id;
    },

    /** Faux si le jeu n'existe pas. duree_min, prototype et regles_pdf ne sont pas touchés. */
    async modifier(id: number, j: JeuSaisi): Promise<boolean> {
      const res = await db.query<{ id: number }>(
        `UPDATE jeu
            SET nom = $1, auteurs = $2, editeur_id = $3, distributeur_id = $4, type_jeu_id = $5,
                age_min = $6, age_max = $7, nb_joueurs_min = $8, nb_joueurs_max = $9
          WHERE id = $10
          RETURNING id`,
        [...valeurs(j), id],
      );
      return res.rows.length > 0;
    },

    /**
     * Faux si le jeu n'existe pas. Un jeu présenté sur un festival est protégé par la clé
     * étrangère de reservation_jeu (RESTRICT) : la base refuse, sans risque de concurrence.
     */
    async supprimer(id: number): Promise<boolean> {
      try {
        const res = await db.query<{ id: number }>('DELETE FROM jeu WHERE id = $1 RETURNING id', [
          id,
        ]);
        return res.rows.length > 0;
      } catch (erreur) {
        // PostgreSQL 18 signale RESTRICT par 23001, PGlite ou des versions plus anciennes par 23503.
        const code = (erreur as { code?: string }).code;
        if (code === VIOLATION_RESTRICT || code === VIOLATION_CLE_ETRANGERE) {
          throw new ErreurConflit(
            'JEU_PRESENTE',
            'Ce jeu est présenté sur un festival : il ne peut pas être supprimé',
          );
        }
        throw erreur;
      }
    },
  };
}

export type JeuDepot = ReturnType<typeof creerJeuDepot>;
