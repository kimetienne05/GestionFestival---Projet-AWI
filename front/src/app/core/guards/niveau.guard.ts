import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { SessionService } from '../services/session.service';

/**
 * Réserve une route aux comptes d'un niveau suffisant (ADR-001).
 * Ergonomie seulement : la sécurité est vérifiée par l'API (DAT, section 6).
 */

export function niveauGuard(niveauMinimum: number): CanMatchFn {

  return (_route, segments) => {

    const session = inject(SessionService);
    if (session.niveau() >= niveauMinimum) return true;
    const retour = '/' + segments.map((s) => s.path).join('/');

    return inject(Router).createUrlTree(['/connexion'], { queryParams: { retour } });
  };
}
