import type { Request, Response } from 'express';
import { ErreurIntrouvable, ErreurMetier, ErreurNonAuthentifie } from '../erreurs.js';
import type { UtilisateurService } from '../services/utilisateur.service.js';
import type { Niveau } from '../types/auth.types.js';
import type { CreationUtilisateur, ModificationUtilisateur } from '../types/utilisateurs.type.js';

/**
 * Construit une erreur de validation HTTP 400.
 */
function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/**
 * Vérifie que le corps de la requête est un objet JSON.
 */
function lireCorps(corps: unknown): Record<string, unknown> {
  if (typeof corps !== 'object' || corps === null || Array.isArray(corps)) {
    throw invalide('Le corps de la requête est invalide');
  }

  return corps as Record<string, unknown>;
}

/**
 * Vérifie l'identifiant reçu dans l'URL.
 * Un identifiant invalide correspond à une ressource introuvable.
 */
function lireId(valeur: unknown): number {
  const id = typeof valeur === 'string' && /^\d+$/.test(valeur) ? Number(valeur) : NaN;

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw new ErreurIntrouvable();
  }

  return id;
}
/**
 * Vérifie le login.
 * La base impose un maximum de 60 caractères.
 */
function lireLogin(valeur: unknown): string {
  if (
    typeof valeur !== 'string' ||
    valeur.trim() === '' ||
    valeur.trim().length > 60 ||
    valeur.includes('\u0000')
  ) {
    throw invalide('Login manquant ou invalide');
  }

  return valeur.trim();
}

/**
 * Vérifie le niveau hiérarchique.
 */
function lireNiveau(valeur: unknown): Niveau {
  if (typeof valeur !== 'number' || !Number.isInteger(valeur) || valeur < 1 || valeur > 5) {
    throw invalide('Le niveau doit être un entier compris entre 1 et 5');
  }

  return valeur as Niveau;
}

/**
 * Vérifie l'indicateur trésorier.
 */
function lireEstTresorier(valeur: unknown): boolean {
  if (typeof valeur !== 'boolean') {
    throw invalide('L’indicateur estTresorier doit être un booléen');
  }

  return valeur;
}

/**
 * Vérifie le mot de passe avant son hachage.
 * bcrypt ne prend en compte que les 72 premiers octets.
 */
function lireMotDePasse(valeur: unknown): string {
  if (
    typeof valeur !== 'string' ||
    valeur.length < 12 ||
    new TextEncoder().encode(valeur).length > 72
  ) {
    throw invalide(
      'Le mot de passe doit contenir au moins 12 caractères et ne pas dépasser 72 octets'
    );
  }

  return valeur;
}

/**
 * Valide les données nécessaires à la création.
 */
function lireCreation(corps: unknown): CreationUtilisateur {
  const donnees = lireCorps(corps);

  return {
    login: lireLogin(donnees.login),
    motDePasse: lireMotDePasse(donnees.motDePasse),
    niveau: lireNiveau(donnees.niveau),
    estTresorier: lireEstTresorier(donnees.estTresorier),
  };
}

/**
 * Valide les données nécessaires à la modification.
 */
function lireModification(corps: unknown): ModificationUtilisateur {
  const donnees = lireCorps(corps);

  return {
    login: lireLogin(donnees.login),
    niveau: lireNiveau(donnees.niveau),
    estTresorier: lireEstTresorier(donnees.estTresorier),
  };
}

/**
 * Récupère l'identifiant du compte connecté.
 */
function lireAdministrateurId(req: Request): number {
  if (!req.utilisateur) {
    throw new ErreurNonAuthentifie();
  }

  return req.utilisateur.id;
}

/**
 * Lit un paramètre de pagination.
 */
function lireEntier(valeur: unknown, nom: string, defaut: number, maximum: number): number {
  if (valeur === undefined) {
    return defaut;
  }

  const nombre = typeof valeur === 'string' && /^\d+$/.test(valeur) ? Number(valeur) : NaN;

  if (!Number.isInteger(nombre) || nombre < 1 || nombre > maximum) {
    throw invalide(`Paramètre ${nom} invalide`);
  }

  return nombre;
}

/**
 * Contrôleur de gestion des comptes utilisateurs.
 */
export function creerUtilisateurControleur(service: UtilisateurService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      const page = lireEntier(req.query.page, 'page', 1, 100000);
      const taille = lireEntier(req.query.taille, 'taille', 25, 100);

      const resultat = await service.lister({ page, taille });

      res.status(200).json(resultat);
    },

    async trouver(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params.id);

      const utilisateur = await service.trouver(id);

      res.status(200).json(utilisateur);
    },

    async creer(req: Request, res: Response): Promise<void> {
      const creation = lireCreation(req.body);

      const utilisateur = await service.creer(creation, lireAdministrateurId(req));

      res.location(`/api/v1/utilisateurs/${utilisateur.id}`).status(201).json(utilisateur);
    },

    async modifier(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params.id);
      const modification = lireModification(req.body);

      const utilisateur = await service.modifier(id, modification, lireAdministrateurId(req));

      res.status(200).json(utilisateur);
    },

    async desactiver(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params.id);

      const utilisateur = await service.desactiver(id, lireAdministrateurId(req));

      res.status(200).json(utilisateur);
    },

    async activer(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params.id);

      const utilisateur = await service.activer(id, lireAdministrateurId(req));

      res.status(200).json(utilisateur);
    },

    async supprimer(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params.id);

      await service.supprimer(id, lireAdministrateurId(req));

      res.status(204).end();
    },

    /**
     * Réinitialise le mot de passe d'un compte.
     * Seul un administrateur peut effectuer cette opération.
     */
    async reinitialiserMotDePasse(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params.id);
      const motDePasse = lireMotDePasse(lireCorps(req.body).motDePasse);

      await service.reinitialiserMotDePasse(
        id,
        motDePasse,
        lireAdministrateurId(req),
      );

      res.status(204).end();
    },
  };
}

export type UtilisateurControleur = ReturnType<typeof creerUtilisateurControleur>;
