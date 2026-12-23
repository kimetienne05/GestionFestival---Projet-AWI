import type { RequestHandler } from 'express';

import {
  DUREE_AUTHENTIFICATION_RECENTE_MINUTES,
} from '../config.js';

import type {
  UtilisateurDepot,
} from '../depots/utilisateur.depot.js';

import {
  ErreurNonAuthentifie,
} from '../erreurs.js';

/**
 * Relit le compte en base pour vérifier
 * que ses droits n'ont pas changé depuis la connexion.
 */
export function creerActualiserCompte(
  depot: Pick<
    UtilisateurDepot,
    'trouverProfilParId'
  >,
): RequestHandler {
  return async (req, _res, next) => {
    const session = req.utilisateur;

    if (!session) {
      throw new ErreurNonAuthentifie();
    }

    const compte = await depot.trouverProfilParId(
      session.id,
    );

    if (!compte || !compte.actif) {
      throw new ErreurNonAuthentifie(
        'COMPTE_INACTIF',
        'Ce compte est désactivé ou inexistant',
      );
    }

    // Les droits viennent désormais de la base,
    // et non des anciennes informations du JWT.

    req.utilisateur = {
      id: compte.id,
      login: compte.login,
      niveau: compte.niveau,
      estTresorier: compte.estTresorier,

      authentifieLe: session.authentifieLe,
    };

    next();
  };
}

/**
 * Exige une authentification de moins de 15 minutes.
 */
export const exigerAuthentificationRecente: RequestHandler = (
  req,
  _res,
  next,
) => {
  if (!req.utilisateur) {
    throw new ErreurNonAuthentifie();
  }

  const authentifieLe =
    req.utilisateur.authentifieLe;

  const maintenant = Math.floor(
    Date.now() / 1000,
  );

  const dureeMax =
    DUREE_AUTHENTIFICATION_RECENTE_MINUTES * 60;

  if (
    typeof authentifieLe !== 'number' ||
    !Number.isSafeInteger(authentifieLe) ||
    authentifieLe > maintenant ||
    maintenant - authentifieLe >= dureeMax
  ) {
    throw new ErreurNonAuthentifie(
      'REAUTHENTIFICATION_REQUISE',
      'Veuillez confirmer votre mot de passe',
    );
  }

  next();
};