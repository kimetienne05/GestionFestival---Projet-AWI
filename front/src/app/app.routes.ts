import { Routes } from '@angular/router';
import { niveauGuard } from './core/guards/niveau.guard';
import { NAVIGATION, accesGuard } from './core/navigation/navigation';
import { visiteurGuard } from './core/guards/visiteur.guard';

const enConstruction = () =>
  import('./shared/page-en-construction/page-en-construction').then((m) => m.PageEnConstruction);

/** Rubriques déjà développées : elles ont leurs propres routes ci-dessous. */
const RUBRIQUES_FAITES = ['/festivals', '/reservations', '/structures', '/comptes', '/jeux'];

/** Entrée de la navigation, pour appliquer la même règle d'accès que le bandeau. */
const rubrique = (chemin: string) => NAVIGATION.find((e) => e.chemin === chemin)!;

/** Rubriques pas encore développées : même règle d'accès que le bandeau, page d'attente. */
const rubriquesAVenir: Routes = NAVIGATION.filter((e) => !RUBRIQUES_FAITES.includes(e.chemin)).map(
  (entree) => ({
    path: entree.chemin.slice(1),
    canMatch: [accesGuard(entree)],
    loadComponent: enConstruction,
    data: { titre: entree.libelle },
  }),
);

export const routes: Routes = [
  {
    // Accueil du visiteur (#65) ; un compte connecté va directement à ses festivals.
    path: '',
    pathMatch: 'full',
    canMatch: [visiteurGuard],
    loadComponent: () => import('./features/accueil/accueil').then((m) => m.Accueil),
  },
  { path: '', pathMatch: 'full', redirectTo: 'festivals' },
  {
    path: 'festivals',
    loadChildren: () =>
      import('./features/festivals/festivals.routes').then((m) => m.FESTIVALS_ROUTES),
  },
  {
    path: 'reservations',
    canMatch: [accesGuard(rubrique('/reservations'))],
    loadChildren: () =>
      import('./features/reservations/reservations.routes').then((m) => m.RESERVATIONS_ROUTES),
  },
  {
    path: 'structures',
    canMatch: [accesGuard(rubrique('/structures'))],
    loadChildren: () =>
      import('./features/structures/structures.routes').then((m) => m.STRUCTURES_ROUTES),
  },
  {
    path: 'comptes',
    canMatch: [accesGuard(rubrique('/comptes'))],
    loadChildren: () => import('./features/comptes/comptes.routes').then((m) => m.COMPTES_ROUTES),
  },
  {
    path: 'jeux',
    canMatch: [accesGuard(rubrique('/jeux'))],
    loadChildren: () => import('./features/jeux/jeux.routes').then((m) => m.JEUX_ROUTES),
  },
  {
    path: 'connexion',
    loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },
  {
    // Tout compte connecté, pour lui-même.
    path: 'mot-de-passe',
    canMatch: [niveauGuard(1)],
    loadComponent: () =>
      import('./features/auth/changer-mot-de-passe/changer-mot-de-passe').then(
        (m) => m.ChangerMotDePasse,
      ),
  },
  ...rubriquesAVenir,
  {
    path: '**',
    loadComponent: () =>
      import('./shared/page-introuvable/page-introuvable').then((m) => m.PageIntrouvable),
  },
];
