import { Routes } from '@angular/router';
import { niveauGuard } from '../../core/guards/niveau.guard';

/** Rôles requis : annexe C du DAT. Ergonomie seulement, l'API vérifie aussi. */
export const STRUCTURES_ROUTES: Routes = [
  {
    // Liste : tout compte (membre et plus).
    path: '',
    loadComponent: () =>
      import('./liste-structures/liste-structures').then((m) => m.ListeStructures),
  },
  {
    // Création : commercial.
    path: 'nouvelle',
    canMatch: [niveauGuard(4)],
    loadComponent: () => import('./fiche-structure/fiche-structure').then((m) => m.FicheStructure),
  },
  {
    // Fiche : lecture pour tout compte, modification par le commercial.
    path: ':id',
    loadComponent: () => import('./fiche-structure/fiche-structure').then((m) => m.FicheStructure),
  },
];
