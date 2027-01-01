import type { Executeur } from '../db/pool.js';
import type { CompteAuthentification, Niveau } from '../types/auth.types.js';
import type { Utilisateur, ModificationUtilisateur } from '../types/utilisateurs.type.js';

interface LigneUtilisateur {
  id: number;
  login: string;
  mot_de_passe_hash: string;
  niveau: number;
  est_tresorier: boolean;
  actif: boolean;
}
/*interface pour la gestion de compte on différencie sans les informations sensibles */
interface LigneProfilUtilisateur {
  id: number;
  login: string;
  niveau: number;
  est_tresorier: boolean;
  actif: boolean;
}

function versCompte(ligne: LigneUtilisateur): CompteAuthentification {
  return {
    id: ligne.id,
    login: ligne.login,
    motDePasseHash: ligne.mot_de_passe_hash,
    niveau: ligne.niveau as Niveau,
    estTresorier: ligne.est_tresorier,
    actif: ligne.actif,
  };
}

/** Seul fichier de l'authentification qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */

export function creerUtilisateurDepot(db: Executeur) {
  return {
    async trouverParLogin(login: string): Promise<CompteAuthentification | null> {
      const res = await db.query<LigneUtilisateur>(
        `SELECT id, login, mot_de_passe_hash, niveau, est_tresorier, actif
           FROM utilisateur
          WHERE login = $1`,
        [login],
      );
      const ligne = res.rows[0];
      return ligne ? versCompte(ligne) : null;
    },

    async trouverParId(id: number): Promise<CompteAuthentification | null> {
      const res = await db.query<LigneUtilisateur>(
        `SELECT id, login, mot_de_passe_hash, niveau, est_tresorier, actif
           FROM utilisateur
          WHERE id = $1`,
        [id],
      );
      const ligne = res.rows[0];
      return ligne ? versCompte(ligne) : null;
    },

    async creer(
      login: string,
      motDePasseHash: string,
      niveau: Niveau,
      estTresorier: boolean,
    ): Promise<number> {
      const res = await db.query<{ id: number }>(
        `INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [login, motDePasseHash, niveau, estTresorier],
      );
      return res.rows[0]!.id;
    },

<<<<<<< HEAD
    async compter(): Promise<number> {
      const res = await db.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total
          FROM utilisateur`,
      );

      return res.rows[0]?.total ?? 0;
    },

    async lister(limite: number, decalage: number): Promise<Utilisateur[]> {
      const res = await db.query<LigneProfilUtilisateur>(
        `SELECT id, login, niveau, est_tresorier, actif
          FROM utilisateur
          ORDER BY id
          LIMIT $1 OFFSET $2`,
        [limite, decalage],
      );

      return res.rows.map(versUtilisateur);
    },

    async trouverProfilParId(id: number): Promise<Utilisateur | null> {
      const res = await db.query<LigneProfilUtilisateur>(
        `SELECT id, login, niveau, est_tresorier, actif
          FROM utilisateur
          WHERE id = $1`,
        [id],
      );

      const ligne = res.rows[0];

      return ligne ? versUtilisateur(ligne) : null;
    },
    async modifier(id: number, modification: ModificationUtilisateur): Promise<Utilisateur | null> {
      const res = await db.query<LigneProfilUtilisateur>(
        `UPDATE utilisateur
            SET login = $1,
                niveau = $2,
                est_tresorier = $3
          WHERE id = $4
          RETURNING id, login, niveau, est_tresorier, actif`,
        [modification.login, modification.niveau, modification.estTresorier, id],
      );

      const ligne = res.rows[0];

      // Si aucune ligne n'a été modifiée le compte n'existe pas.
      return ligne ? versUtilisateur(ligne) : null;
    },
    async desactiver(id: number): Promise<Utilisateur | null> {
      const res = await db.query<LigneProfilUtilisateur>(
        `UPDATE utilisateur
            SET actif = FALSE
          WHERE id = $1
          RETURNING id, login, niveau, est_tresorier, actif`,
        [id],
      );

      const ligne = res.rows[0];

      return ligne ? versUtilisateur(ligne) : null;
    },

    async activer(id: number): Promise<Utilisateur | null> {
      const res = await db.query<LigneProfilUtilisateur>(
        `UPDATE utilisateur
            SET actif = TRUE
          WHERE id = $1
          RETURNING id, login, niveau, est_tresorier, actif`,
        [id],
      );

      const ligne = res.rows[0];

      return ligne ? versUtilisateur(ligne) : null;
    },

    async supprimer(id: number): Promise<boolean> {
      const res = await db.query(
        `DELETE FROM utilisateur
          WHERE id = $1`,
        [id],
      );

      // true si un utilisateur a été supprimé false sinon.

      return res.rowCount === 1;
    },
    /* permet de vérifier si on ne supprime/perd pas le dernier admin
      à utiliser dans le cas d'une supression ou modification d'un utilisateur
    */
    async compterAdministrateursActifs(): Promise<number> {
      const res = await db.query<{ nombre: number }>(
        `SELECT COUNT(*)::int AS nombre
          FROM utilisateur
          WHERE niveau = 5
            AND actif = TRUE`,
      );

      return res.rows[0]!.nombre;
    },

    /*permet de vérifier si un utilisateurs a des actions enregistrée
      si c'est le cas on ne pas le supprimer, car impact la traçabilité
    */
    async possedeActions(id: number): Promise<boolean> {
      const res = await db.query<{ possede_actions: boolean }>(
        `SELECT (
            EXISTS (
              SELECT 1
              FROM reservation
              WHERE createur_id = $1
            )
            OR EXISTS (
              SELECT 1
              FROM contact_suivi
              WHERE auteur_id = $1
            )
            OR EXISTS (
              SELECT 1
              FROM facture
              WHERE creee_par = $1
            )
            OR EXISTS (
              SELECT 1
              FROM paiement
              WHERE enregistre_par = $1
            )
        ) AS possede_actions`,
        [id],
      );

      // La requête retourne une seule ligne contenant
      // un booléen nommé possede_actions.

      return res.rows[0]!.possede_actions;
    },

    async verrouillerComptes(): Promise<void> {
      await db.query('LOCK TABLE utilisateur IN SHARE ROW EXCLUSIVE MODE');
    },

    /**
     * Remplace le hash du mot de passe d'un utilisateur.
     */
    async reinitialiserMotDePasse(id: number, motDePasseHash: string): Promise<void> {
      await db.query(
        `UPDATE utilisateur
            SET mot_de_passe_hash = $1
          WHERE id = $2`,
        [motDePasseHash, id],
      );
    },
  };
}

function versUtilisateur(ligne: LigneProfilUtilisateur): Utilisateur {
  return {
    id: ligne.id,
    login: ligne.login,
    niveau: ligne.niveau as Niveau,
    estTresorier: ligne.est_tresorier,
    actif: ligne.actif,
=======
    async changerMotDePasse(id: number, motDePasseHash: string): Promise<void> {
      await db.query('UPDATE utilisateur SET mot_de_passe_hash = $2 WHERE id = $1', [
        id,
        motDePasseHash,
      ]);
    },
>>>>>>> 10fea49fe52868b882c4e2b999cfcf4d7a43a3bb
  };
}

export type UtilisateurDepot = ReturnType<typeof creerUtilisateurDepot>;
