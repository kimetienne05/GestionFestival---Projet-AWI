import { Routes } from '@angular/router';

/** Gestion des comptes (UC9), réservée à l'administrateur par la garde de la rubrique et par l'API. */
export const COMPTES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./liste-comptes/liste-comptes').then((m) => m.ListeComptes),
  },
  {
    path: 'nouveau',
    loadComponent: () => import('./fiche-compte/fiche-compte').then((m) => m.FicheCompte),
  },
  {
    path: ':id',
    loadComponent: () => import('./fiche-compte/fiche-compte').then((m) => m.FicheCompte),
  },
];
