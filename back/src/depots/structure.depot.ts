import type { Executeur } from '../db/pool.js';
import { ErreurConflit } from '../erreurs.js';
import type { RechercheStructures, Structure, StructureSaisie } from '../types/structure.types.js';

/**
 * Codes PostgreSQL d'une suppression bloquée par une clé étrangère :
 * 23001 pour ON DELETE RESTRICT (reservation.exposant_id, jeu.editeur_id…), 23503 pour NO ACTION.
 */
const SUPPRESSION_BLOQUEE = ['23001', '23503'];

/** Colonnes d'une structure, déjà en camelCase pour l'API. */
const COLONNES_STRUCTURE = `id, nom, email, telephone, adresse, ville, pays,
       logo_url AS "logoUrl",
       est_editeur AS "estEditeur",
       est_distributeur AS "estDistributeur",
       est_exposant AS "estExposant",
       est_association AS "estAssociation",
       client_douteux AS "clientDouteux"`;

/** Tri autorisé → expression SQL : liste fermée, jamais la valeur reçue (pas d'injection). */
const ORDRE_SQL = {
  nom: { asc: 'lower(nom) ASC, id', desc: 'lower(nom) DESC, id' },
  // Les structures sans ville vont à la fin, dans les deux sens.
  ville: {
    asc: 'lower(ville) ASC NULLS LAST, lower(nom), id',
    desc: 'lower(ville) DESC NULLS LAST, lower(nom), id',
  },
} as const;

/**
 * Condition et paramètres des filtres de la liste.
 * Rôles : $1, tableau de texte (vide : aucun filtre) ; recherche : $2 (null : aucun filtre).
 */
const FILTRE_LISTE = `
  (cardinality($1::text[]) = 0
     OR ('editeur' = ANY($1) AND est_editeur)
     OR ('distributeur' = ANY($1) AND est_distributeur)
     OR ('exposant' = ANY($1) AND est_exposant))
  AND ($2::text IS NULL
     OR nom ILIKE '%' || $2 || '%'
     OR ville ILIKE '%' || $2 || '%'
     OR pays ILIKE '%' || $2 || '%')`;

/** Échappe % et _ : la recherche porte sur le texte tapé, pas sur un motif LIKE. */
function echapperLike(texte: string): string {
  return texte.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerStructureDepot(db: Executeur) {
  return {
    async compter(r: RechercheStructures): Promise<number> {
      const res = await db.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM structure WHERE ${FILTRE_LISTE}`,
        [r.roles, r.recherche === null ? null : echapperLike(r.recherche)],
      );
      return res.rows[0]?.total ?? 0;
    },

    async lister(r: RechercheStructures): Promise<Structure[]> {
      const ordre = ORDRE_SQL[r.tri][r.croissant ? 'asc' : 'desc'];
      const res = await db.query<Structure>(
        `SELECT ${COLONNES_STRUCTURE}
           FROM structure
          WHERE ${FILTRE_LISTE}
          ORDER BY ${ordre}
          LIMIT $3 OFFSET $4`,
        [
          r.roles,
          r.recherche === null ? null : echapperLike(r.recherche),
          r.taille,
          (r.page - 1) * r.taille,
        ],
      );
      return res.rows;
    },

    async trouverParId(id: number): Promise<Structure | null> {
      const res = await db.query<Structure>(
        `SELECT ${COLONNES_STRUCTURE} FROM structure WHERE id = $1`,
        [id],
      );
      return res.rows[0] ?? null;
    },

    async creer(s: StructureSaisie): Promise<Structure> {
      const res = await db.query<Structure>(
        `INSERT INTO structure (nom, email, telephone, adresse, ville, pays, logo_url,
                                est_editeur, est_distributeur, est_exposant)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING ${COLONNES_STRUCTURE}`,
        [
          s.nom,
          s.email,
          s.telephone,
          s.adresse,
          s.ville,
          s.pays,
          s.logoUrl,
          s.estEditeur,
          s.estDistributeur,
          s.estExposant,
        ],
      );
      return res.rows[0]!;
    },

    /** Remplace les champs saisis ; est_association et client_douteux ne changent pas. Null : introuvable. */
    async modifier(id: number, s: StructureSaisie): Promise<Structure | null> {
      const res = await db.query<Structure>(
        `UPDATE structure
            SET nom = $2, email = $3, telephone = $4, adresse = $5, ville = $6, pays = $7,
                logo_url = $8, est_editeur = $9, est_distributeur = $10, est_exposant = $11
          WHERE id = $1
          RETURNING ${COLONNES_STRUCTURE}`,
        [
          id,
          s.nom,
          s.email,
          s.telephone,
          s.adresse,
          s.ville,
          s.pays,
          s.logoUrl,
          s.estEditeur,
          s.estDistributeur,
          s.estExposant,
        ],
      );
      return res.rows[0] ?? null;
    },

    /**
     * Supprime une structure et ses contacts (ON DELETE CASCADE). Faux : introuvable.
     * Des réservations ou des jeux y font référence (ON DELETE RESTRICT) : 409.
     */
    async supprimer(id: number): Promise<boolean> {
      try {
        const res = await db.query('DELETE FROM structure WHERE id = $1', [id]);
        return (res.rowCount ?? 0) > 0;
      } catch (erreur) {
        if (SUPPRESSION_BLOQUEE.includes((erreur as { code?: string }).code ?? '')) {
          throw new ErreurConflit(
            'STRUCTURE_UTILISEE',
            'Cette structure a des réservations ou des jeux : elle ne peut pas être supprimée',
          );
        }
        throw erreur;
      }
    },
  };
}

export type StructureDepot = ReturnType<typeof creerStructureDepot>;
