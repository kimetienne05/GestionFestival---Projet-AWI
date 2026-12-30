import type { Request, RequestHandler } from 'express';
import { NOM_COOKIE_JETON } from '../config.js';
import type { UtilisateurDepot } from '../depots/utilisateur.depot.js';
import { ErreurNonAuthentifie } from '../erreurs.js';
import type { AuthService } from '../services/auth.service.js';

/** Lit le jeton dans le cookie, le vérifie et renseigne `req.utilisateur`. Sinon : 401. */

/** RequestHandler est un type d’Express côté serveur : il désigne une fonction (req, res, next) */

/** CreerAuthentifier est une fabrique :
 * - lit le cookie jeton dans la requête reçue (req.cookies, rempli par cookie-parser) ;
 * - refuse avec un 401 s’il est absent ou vide ;
 * - vérifie sa signature et sa date d’expiration avec authService.verifierJeton. S’il est falsifié ou expiré, le service lève lui-même un 401 ;
 * - range le compte connecté dans req.utilisateur, pour que la suite (contrôle des droits, contrôleur, service) sache qui fait la requête ;
 * - appelle next(), ce qui passe la main à l’étape suivante.
 */

export function creerAuthentifier(
  authService: AuthService,
  depot: Pick<UtilisateurDepot, 'trouverProfilParId'>,
): RequestHandler {
  return async (req, _res, next) => {
    const jeton: unknown = req.cookies?.[NOM_COOKIE_JETON];

    if (typeof jeton !== 'string' || jeton === '') {
      throw new ErreurNonAuthentifie();
    }
    req.utilisateur = authService.verifierJeton(jeton);
    await actualiserUtilisateur(req, depot);

    /** passe la main à la fonction d'après : ici exigerNiveau */
    next();
  };
}

/**
 * Variante pour les routes publiques dont la réponse s'enrichit pour un compte connecté
 * (GET /festivals/:id/zones-tarifaires : prix dès le niveau membre, annexe G).
 * Sans cookie : visiteur, on continue sans `req.utilisateur`. Cookie présent mais invalide : 401,
 * comme authentifier (le front sait alors que la session a expiré).
 */
export function creerAuthentifierSiPossible(
  authService: AuthService,
  depot: Pick<UtilisateurDepot, 'trouverProfilParId'>,
): RequestHandler {
  return async (req, _res, next) => {
    const jeton: unknown = req.cookies?.[NOM_COOKIE_JETON];
    if (typeof jeton === 'string' && jeton !== '') {
      req.utilisateur = authService.verifierJeton(jeton);
      await actualiserUtilisateur(req, depot);
    }
    next();
  };
}

/**
 * Relit le compte en base pour vérifier que ses droits sont toujours valides.
 */
async function actualiserUtilisateur(
  req: Request,
  depot: Pick<UtilisateurDepot, 'trouverProfilParId'>,
): Promise<void> {
  const session = req.utilisateur;

  if (!session) {
    throw new ErreurNonAuthentifie();
  }

  const compte = await depot.trouverProfilParId(session.id);

  if (!compte || !compte.actif) {
    throw new ErreurNonAuthentifie('COMPTE_INACTIF', 'Ce compte est désactivé ou inexistant');
  }

  req.utilisateur = {
    id: compte.id,
    login: compte.login,
    niveau: compte.niveau,
    estTresorier: compte.estTresorier,
    authentifieLe: session.authentifieLe,
  };
}
