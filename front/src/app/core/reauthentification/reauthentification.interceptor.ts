import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { ErreurApi } from '../models/api.types';
import { ReauthentificationAnnulee, ReauthentificationService } from './reauthentification.service';

/**
 * Opérations sensibles (ADR-006) : si le mot de passe a été saisi il y a trop longtemps, l'API répond
 * 401 REAUTHENTIFICATION_REQUISE. On redemande le mot de passe, puis on renvoie la même requête.
 * Placé après apiInterceptor, qui ne voit donc ce 401 que si la session a vraiment expiré.
 */
export const reauthentificationInterceptor: HttpInterceptorFn = (requete, suivant) => {
  const reauthentification = inject(ReauthentificationService);

  return suivant(requete).pipe(
    catchError((erreur: unknown) => {
      const requise =
        erreur instanceof HttpErrorResponse &&
        erreur.status === 401 &&
        (erreur.error as ErreurApi | null)?.code === 'REAUTHENTIFICATION_REQUISE';
      if (!requise) return throwError(() => erreur);

      return reauthentification.demander().pipe(
        switchMap((issue) => {
          if (issue === 'confirmee') return suivant(requete);
          return throwError(() => (issue === 'annulee' ? new ReauthentificationAnnulee() : erreur));
        }),
      );
    }),
  );
};
