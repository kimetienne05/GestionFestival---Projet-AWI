import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'festivals' },
  { path: 'festivals', loadChildren: () => import('./features/festivals/festivals.routes').then((m) => m.FESTIVALS_ROUTES) },
  { path: 'connexion', loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES) },
  { path: '**', loadComponent: () => import('./shared/page-introuvable/page-introuvable').then((m) => m.PageIntrouvable) },
];
