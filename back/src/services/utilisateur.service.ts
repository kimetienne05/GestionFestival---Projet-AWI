import type { Transactionneur } from '../db/transaction.js';

import { creerUtilisateurDepot, type UtilisateurDepot } from '../depots/utilisateur.depot.js';

import {
  ErreurConflit,
  ErreurDroits,
  ErreurIntrouvable,
  ErreurNonAuthentifie,
} from '../erreurs.js';

import type {
  CreationUtilisateur,
  ModificationUtilisateur,
  Utilisateur,
} from '../types/utilisateurs.type.js';

import { hacherMotDePasse } from './auth.service.js';

/**
 * Vérifie si une erreur PostgreSQL correspond
 * au code et éventuellement à la contrainte attendus.
 */
function estErreurSql(erreur: unknown, code: string, contrainte?: string): boolean {
  if (
    typeof erreur !== 'object' ||
    erreur === null ||
    !('code' in erreur) ||
    erreur.code !== code
  ) {
    return false;
  }

  return contrainte === undefined || ('constraint' in erreur && erreur.constraint === contrainte);
}

function loginDejaUtilise(): ErreurConflit {
  return new ErreurConflit('LOGIN_DEJA_UTILISE', 'Ce login est déjà utilisé');
}

function utilisateurAvecActions(): ErreurConflit {
  return new ErreurConflit(
    'UTILISATEUR_AVEC_ACTIONS',
    'Ce compte possède des actions enregistrées. Il doit être désactivé plutôt que supprimé',
  );
}

/**
 * Règles métier de la gestion des comptes.
 */
export function creerUtilisateurService(depot: UtilisateurDepot, transaction: Transactionneur) {
  /**
   * Récupère un utilisateur sans son mot de passe.
   */
  async function trouverUtilisateur(
    id: number,
    source: UtilisateurDepot = depot,
  ): Promise<Utilisateur> {
    const utilisateur = await source.trouverProfilParId(id);

    if (!utilisateur) {
      throw new ErreurIntrouvable('Utilisateur introuvable');
    }

    return utilisateur;
  }

  /**
   * Vérifie que le compte qui effectue une modification
   * est toujours actif et administrateur.
   */
  async function verifierAdministrateur(id: number, source: UtilisateurDepot): Promise<void> {
    const administrateur = await source.trouverProfilParId(id);

    if (!administrateur || !administrateur.actif) {
      throw new ErreurNonAuthentifie('COMPTE_INACTIF', 'Ce compte ne permet plus de se connecter');
    }

    if (administrateur.niveau !== 5) {
      throw new ErreurDroits();
    }
  }

  /**
   * Vérifie qu'une opération ne fait pas disparaître
   * le dernier administrateur actif.
   */
  async function verifierDernierAdministrateur(
    utilisateur: Utilisateur,
    source: UtilisateurDepot,
  ): Promise<void> {
    if (utilisateur.niveau !== 5 || !utilisateur.actif) {
      return;
    }

    const nombre = await source.compterAdministrateursActifs();

    if (nombre <= 1) {
      throw new ErreurConflit(
        'DERNIER_ADMINISTRATEUR',
        'Le dernier administrateur actif doit être conservé',
      );
    }
  }

  /**
   * Exécute une modification de compte dans une transaction.
   * Toutes les requêtes utilisent le même client PostgreSQL.
   */
  async function ecrire<T>(
    administrateurId: number,
    travail: (ecriture: UtilisateurDepot) => Promise<T>,
  ): Promise<T> {
    return transaction(async (client) => {
      const ecriture = creerUtilisateurDepot(client);

      await ecriture.verrouillerComptes();

      await verifierAdministrateur(administrateurId, ecriture);

      return travail(ecriture);
    });
  }

  return {

    /**
     * Récupère une page d'utilisateurs avec le nombre total de comptes.
     */
    async lister({
      page,
      taille,
    }: {
      page: number;
      taille: number;
    }): Promise<{ elements: Utilisateur[]; total: number }> {
      const [total, utilisateurs] = await Promise.all([
        depot.compter(),
        depot.lister(taille, (page - 1) * taille),
      ]);

      return {
        elements: utilisateurs,
        total,
      };
    },

    /**
     * Récupère un utilisateur par son identifiant.
     */
    async trouver(id: number): Promise<Utilisateur> {
      return trouverUtilisateur(id);
    },

    /**
     * Crée un nouveau compte.
     */
    async creer(creation: CreationUtilisateur, administrateurId: number): Promise<Utilisateur> {
      const motDePasseHash = await hacherMotDePasse(creation.motDePasse);

      try {
        return await ecrire(administrateurId, async (ecriture) => {
          const existant = await ecriture.trouverParLogin(creation.login);

          if (existant) {
            throw loginDejaUtilise();
          }

          const id = await ecriture.creer(
            creation.login,
            motDePasseHash,
            creation.niveau,
            creation.estTresorier,
          );

          return trouverUtilisateur(id, ecriture);
        });
      } catch (erreur) {
        if (estErreurSql(erreur, '23505', 'utilisateur_login_key')) {
          throw loginDejaUtilise();
        }

        throw erreur;
      }
    },

    /**
     * Modifie le login, le niveau et l'indicateur trésorier.
     */
    async modifier(
      id: number,
      modification: ModificationUtilisateur,
      administrateurId: number,
    ): Promise<Utilisateur> {
      try {
        return await ecrire(administrateurId, async (ecriture) => {
          const utilisateur = await trouverUtilisateur(id, ecriture);

          const existant = await ecriture.trouverParLogin(modification.login);

          if (existant && existant.id !== id) {
            throw loginDejaUtilise();
          }

          // Une rétrogradation peut faire perdre
          // le dernier administrateur actif.
          if (modification.niveau !== 5) {
            await verifierDernierAdministrateur(utilisateur, ecriture);
          }

          const resultat = await ecriture.modifier(id, modification);

          if (!resultat) {
            throw new ErreurIntrouvable('Utilisateur introuvable');
          }

          return resultat;
        });
      } catch (erreur) {
        if (estErreurSql(erreur, '23505', 'utilisateur_login_key')) {
          throw loginDejaUtilise();
        }

        throw erreur;
      }
    },

    /**
     * Désactive un compte sans supprimer son historique.
     */
    async desactiver(id: number, administrateurId: number): Promise<Utilisateur> {
      return ecrire(administrateurId, async (ecriture) => {
        const utilisateur = await trouverUtilisateur(id, ecriture);

        await verifierDernierAdministrateur(utilisateur, ecriture);

        const resultat = await ecriture.desactiver(id);

        if (!resultat) {
          throw new ErreurIntrouvable('Utilisateur introuvable');
        }

        return resultat;
      });
    },

    /**
     * Réactive un compte désactivé.
     */
    async activer(id: number, administrateurId: number): Promise<Utilisateur> {
      return ecrire(administrateurId, async (ecriture) => {
        await trouverUtilisateur(id, ecriture);

        const resultat = await ecriture.activer(id);

        if (!resultat) {
          throw new ErreurIntrouvable('Utilisateur introuvable');
        }

        return resultat;
      });
    },

    /**
     * Supprime un compte uniquement s'il ne possède
     * aucune action enregistrée.
     */
    async supprimer(id: number, administrateurId: number): Promise<void> {
      try {
        await ecrire(administrateurId, async (ecriture) => {
          const utilisateur = await trouverUtilisateur(id, ecriture);

          await verifierDernierAdministrateur(utilisateur, ecriture);

          if (await ecriture.possedeActions(id)) {
            throw utilisateurAvecActions();
          }

          if (!(await ecriture.supprimer(id))) {
            throw new ErreurIntrouvable('Utilisateur introuvable');
          }
        });
      } catch (erreur) {
        // Une référence peut empêcher la suppression,
        // même si la vérification précédente a réussi.
        if (estErreurSql(erreur, '23503')) {
          throw utilisateurAvecActions();
        }

        throw erreur;
      }
    },

    /**
     * Réinitialise le mot de passe d'un utilisateur.
     */
    async reinitialiserMotDePasse(
      id: number,
      motDePasse: string,
      administrateurId: number,
    ): Promise<void> {
      const motDePasseHash = await hacherMotDePasse(motDePasse);

      await ecrire(administrateurId, async (ecriture) => {
        await trouverUtilisateur(id, ecriture);

        await ecriture.reinitialiserMotDePasse(id, motDePasseHash);
      });
    },
  };
}

export type UtilisateurService = ReturnType<typeof creerUtilisateurService>;
