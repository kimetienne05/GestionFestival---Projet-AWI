import { Routes } from '@angular/router';
import { NAVIGATION, accesGuard } from './core/navigation/navigation';

const enConstruction = () =>
  import('./shared/page-en-construction/page-en-construction').then((m) => m.PageEnConstruction);

/** Rubriques pas encore développées : même règle d'accès que le bandeau, page d'attente. */
const rubriquesAVenir: Routes = NAVIGATION.filter((e) => e.chemin !== '/festivals').map(
  (entree) => ({
    path: entree.chemin.slice(1),
    canMatch: [accesGuard(entree)],
    loadComponent: enConstruction,
    data: { titre: entree.libelle },
  }),
);

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'festivals' },
  {
    path: 'festivals',
    loadChildren: () =>
      import('./features/festivals/festivals.routes').then((m) => m.FESTIVALS_ROUTES),
  },
  {
    path: 'connexion',
    loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },
  ...rubriquesAVenir,
  {
    path: '**',
    loadComponent: () =>
      import('./shared/page-introuvable/page-introuvable').then((m) => m.PageIntrouvable),
  },
];
