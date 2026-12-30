import type { RequestHandler } from 'express';

import { DUREE_AUTHENTIFICATION_RECENTE_MINUTES } from '../config.js';

import { ErreurNonAuthentifie } from '../erreurs.js';

/**
 * Exige une authentification de moins de 15 minutes.
 */
export const exigerAuthentificationRecente: RequestHandler = (req, _res, next) => {
  if (!req.utilisateur) {
    throw new ErreurNonAuthentifie();
  }

  const authentifieLe = req.utilisateur.authentifieLe;

  const maintenant = Math.floor(Date.now() / 1000);

  const dureeMax = DUREE_AUTHENTIFICATION_RECENTE_MINUTES * 60;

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
