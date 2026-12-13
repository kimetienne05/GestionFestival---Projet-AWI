import { Routes } from '@angular/router';

/** Rôles requis : annexe C du DAT. Ergonomie seulement, l'API vérifie aussi. */
export const STRUCTURES_ROUTES: Routes = [
  {
    // Liste : tout compte (membre et plus).
    path: '',
    loadComponent: () =>
      import('./liste-structures/liste-structures').then((m) => m.ListeStructures),
  },
];
