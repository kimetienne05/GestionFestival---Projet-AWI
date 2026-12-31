import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { ErreurApi } from '../models/api.types';
import { SessionService } from '../services/session.service';

/** Routes où un 401 est une réponse attendue, pas une session expirée. */

const ROUTES_SANS_REDIRECTION = [
  '/api/v1/auth/connexion',
  '/api/v1/auth/moi',
  '/api/v1/auth/confirmation',
];

/**
 * Intercepteur appelé automatiquement sur chaque requête HTTP (DAT, section 4.1) :
 * - joint le cookie de session aux appels à l'API (withCredentials) ;
 * - sur un 401 (sauf mot de passe refusé : la session est toujours valable), oublie le profil et renvoie vers la page de connexion, en gardant la page demandée.
 */

export const apiInterceptor: HttpInterceptorFn = (requete, suivant) => {
  const session = inject(SessionService);
  const routeur = inject(Router);

  const avecCookie = requete.url.startsWith('/api/')
    ? requete.clone({ withCredentials: true })
    : requete;

  return suivant(avecCookie).pipe(
    catchError((erreur: unknown) => {
      const urlAttendue = ROUTES_SANS_REDIRECTION.includes(requete.url);
      const motDePasseRefuse =
        erreur instanceof HttpErrorResponse &&
        (erreur.error as ErreurApi | null)?.code === 'IDENTIFIANTS_INVALIDES';
      if (
        erreur instanceof HttpErrorResponse &&
        erreur.status === 401 &&
        !urlAttendue &&
        !motDePasseRefuse
      ) {
        session.oublier();
        void routeur.navigate(['/connexion'], { queryParams: { retour: routeur.url } });
      }
      return throwError(() => erreur);
    }),
  );
};
