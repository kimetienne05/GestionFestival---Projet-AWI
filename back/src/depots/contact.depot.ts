import type { Executeur } from '../db/pool.js';
import type { ContactSaisi } from '../types/contact.types.js';

/** Ligne de la table contact. */
export interface LigneContact {
  id: number;
  structure_id: number;
  nom: string;
  prenom: string | null;
  tel_mobile: string | null;
  tel_fixe: string | null;
  fonction: string | null;
  email: string | null;
}

const COLONNES = 'id, structure_id, nom, prenom, tel_mobile, tel_fixe, fonction, email';

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerContactDepot(db: Executeur) {
  return {
    async structureExiste(structureId: number): Promise<boolean> {
      const res = await db.query('SELECT 1 FROM structure WHERE id = $1', [structureId]);
      return res.rows.length > 0;
    },

    async listerParStructure(structureId: number): Promise<LigneContact[]> {
      const res = await db.query<LigneContact>(
        `SELECT ${COLONNES} FROM contact WHERE structure_id = $1 ORDER BY lower(nom), lower(prenom), id`,
        [structureId],
      );
      return res.rows;
    },

    /** Ajoute un contact ; null si la structure n'existe pas (vérifié dans la même requête). */
    async creer(structureId: number, c: ContactSaisi): Promise<LigneContact | null> {
      const res = await db.query<LigneContact>(
        `INSERT INTO contact (structure_id, nom, prenom, tel_mobile, tel_fixe, fonction, email)
         SELECT s.id, $2, $3, $4, $5, $6, $7 FROM structure s WHERE s.id = $1
         RETURNING ${COLONNES}`,
        [structureId, c.nom, c.prenom, c.telMobile, c.telFixe, c.fonction, c.email],
      );
      return res.rows[0] ?? null;
    },

    /** Remplace un contact ; null s'il n'existe pas ou s'il appartient à une autre structure. */
    async modifier(
      structureId: number,
      contactId: number,
      c: ContactSaisi,
    ): Promise<LigneContact | null> {
      const res = await db.query<LigneContact>(
        `UPDATE contact
            SET nom = $3, prenom = $4, tel_mobile = $5, tel_fixe = $6, fonction = $7, email = $8
          WHERE id = $2 AND structure_id = $1
         RETURNING ${COLONNES}`,
        [structureId, contactId, c.nom, c.prenom, c.telMobile, c.telFixe, c.fonction, c.email],
      );
      return res.rows[0] ?? null;
    },

    /** Supprime un contact ; faux s'il n'existe pas ou s'il appartient à une autre structure. */
    async supprimer(structureId: number, contactId: number): Promise<boolean> {
      const res = await db.query<{ id: number }>(
        'DELETE FROM contact WHERE id = $2 AND structure_id = $1 RETURNING id',
        [structureId, contactId],
      );
      return res.rows.length > 0;
    },
  };
}

export type ContactDepot = ReturnType<typeof creerContactDepot>;
