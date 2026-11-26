import { Routes } from '@angular/router';
import { niveauGuard } from '../../core/guards/niveau.guard';

export const FESTIVALS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('../festivals/liste-festivals/liste-festivals').then((m) => m.ListeFestivals) },
  {
    // Création d'un festival (administrateur) : issue suivante, page d'attente en attendant.
    path: 'nouveau',
    canMatch: [niveauGuard(5)],
    loadComponent: () =>
      import('../../shared/page-en-construction/page-en-construction').then((m) => m.PageEnConstruction),
    data: { titre: 'Nouveau festival' },
  },
];
