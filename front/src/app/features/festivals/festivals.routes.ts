import { Routes } from '@angular/router';
import { niveauGuard } from '../../core/guards/niveau.guard';

export const FESTIVALS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../festivals/liste-festivals/liste-festivals').then((m) => m.ListeFestivals),
  },
  {
    // Création d'un festival : administrateur (annexe C) ; l'API le vérifie aussi.
    path: 'nouveau',
    canMatch: [niveauGuard(5)],
    loadComponent: () =>
      import('./nouveau-festival/nouveau-festival').then((m) => m.NouveauFestivalPage),
  },
  {
    // Modification d'un festival : administrateur (annexe C) ; l'API le vérifie aussi.
    path: ':id/modifier',
    canMatch: [niveauGuard(5)],
    loadComponent: () =>
      import('./modifier-festival/modifier-festival').then((m) => m.ModifierFestivalPage),
  },
  {
    // Zones du plan d'un festival : lecture pour tout compte, écriture par l'administrateur.
    path: ':id/zones-plan',
    canMatch: [niveauGuard(1)],
    loadComponent: () => import('./zones-plan/zones-plan').then((m) => m.ZonesPlanPage),
  },
  {
    // Zones tarifaires d'un festival : lecture pour tout compte, ajout et suppression par l'administrateur.
    path: ':id/zones',
    canMatch: [niveauGuard(1)],
    loadComponent: () =>
      import('./zones-tarifaires/zones-tarifaires').then((m) => m.ZonesTarifairesPage),
  },
  {
    // Page publique d'un festival (#65) : après « nouveau », pour ne pas la masquer.
    path: ':id',
    loadComponent: () => import('./detail-festival/detail-festival').then((m) => m.DetailFestival),
  },
];
