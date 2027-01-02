import { Routes } from '@angular/router';

/** La rubrique est déjà protégée dans app.routes (membre et plus, annexe C du DAT). */
export const JEUX_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./liste-jeux-festival/liste-jeux-festival').then((m) => m.ListeJeuxFestival),
  },
];