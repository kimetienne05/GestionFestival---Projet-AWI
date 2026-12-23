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
  // Contacts de suivi, notes et workflow : lecture pour le trésorier (annexe C, colonne « Trés. »).
  { libelle: 'Suivi des exposants', chemin: '/suivi', niveauMin: 4, aussiTresorier: true },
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

/**
 * Garde de route qui applique la même règle que la navigation. Refus : le visiteur va à la page
 * de connexion ; un compte connecté sans les droits revient à l'accueil (se reconnecter n'y changerait rien).
 */
export function accesGuard(entree: EntreeNavigation): CanMatchFn {
  return (_route, segments) => {
    const profil = inject(SessionService).profil();
    if (peutAcceder(entree, profil)) return true;
    return refuser(profil !== null, segments);
  };
}

/** Redirection d'un accès refusé : connexion pour le visiteur, accueil pour un compte connecté. */
export function refuser(connecte: boolean, segments: { path: string }[]) {
  const routeur = inject(Router);
  if (connecte) return routeur.createUrlTree(['/']);
  const retour = '/' + segments.map((s) => s.path).join('/');
  return routeur.createUrlTree(['/connexion'], { queryParams: { retour } });
}
