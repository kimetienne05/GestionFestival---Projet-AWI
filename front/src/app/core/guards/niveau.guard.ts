import { inject } from '@angular/core';
import { CanMatchFn } from '@angular/router';
import { refuser } from '../navigation/navigation';
import { SessionService } from '../services/session.service';

/**
 * Réserve une route aux comptes d'un niveau suffisant (ADR-001).
 * Refus : connexion pour le visiteur, accueil pour un compte connecté.
 * Ergonomie seulement : la sécurité est vérifiée par l'API (DAT, section 6).
 */

export function niveauGuard(niveauMinimum: number): CanMatchFn {
  return (_route, segments) => {
    const session = inject(SessionService);
    if (session.niveau() >= niveauMinimum) return true;
    return refuser(session.estConnecte(), segments);
  };
}
