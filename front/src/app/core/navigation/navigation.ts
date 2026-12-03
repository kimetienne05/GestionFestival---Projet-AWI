import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { Profil } from '../models/api.types';
import { SessionService } from '../services/session.service';

/**
 * Une rubrique de la navigation, et le rôle minimal pour y accéder (annexe C du DAT).
 * Cette liste est la seule source : le bandeau affiche les rubriques permises et les routes
 * utilisent la même règle (accesGuard). Ergonomie seulement : la sécurité est dans l'API.
 */
export interface EntreeNavigation {
  libelle: string;
  chemin: string;
  /** Niveau minimal (1 membre … 5 administrateur) ; 0 : visible aussi par le visiteur. */
  niveauMin: number;
  /** Vrai si l'indicateur trésorier suffit, quel que soit le niveau (ADR-013). */
  aussiTresorier?: boolean;
}

export const NAVIGATION: readonly EntreeNavigation[] = [
  { libelle: 'Festivals', chemin: '/festivals', niveauMin: 0 },
  { libelle: 'Suivi des exposants', chemin: '/suivi', niveauMin: 4 },
  { libelle: 'Réservations', chemin: '/reservations', niveauMin: 1 },
  { libelle: 'Structures', chemin: '/structures', niveauMin: 1 },
  { libelle: 'Jeux', chemin: '/jeux', niveauMin: 1 },
  { libelle: 'Plan', chemin: '/plan', niveauMin: 1 },
  { libelle: 'Facturation', chemin: '/facturation', niveauMin: 4, aussiTresorier: true },
  { libelle: 'Comptes', chemin: '/comptes', niveauMin: 5 },
];

/** Le compte (ou le visiteur, profil null) peut-il ouvrir cette rubrique ? */
export function peutAcceder(entree: EntreeNavigation, profil: Profil | null): boolean {
  if (entree.niveauMin === 0) return true;
  if (!profil) return false;
  return profil.niveau >= entree.niveauMin || (entree.aussiTresorier === true && profil.tresorier);
}

/** Rubriques à afficher pour ce compte, dans l'ordre de NAVIGATION. */
export function entreesVisibles(profil: Profil | null): EntreeNavigation[] {
  return NAVIGATION.filter((e) => peutAcceder(e, profil));
}

/** Garde de route qui applique la même règle que la navigation ; sinon, page de connexion. */
export function accesGuard(entree: EntreeNavigation): CanMatchFn {
  return (_route, segments) => {
    if (peutAcceder(entree, inject(SessionService).profil())) return true;
    const retour = '/' + segments.map((s) => s.path).join('/');
    return inject(Router).createUrlTree(['/connexion'], { queryParams: { retour } });
  };
}
