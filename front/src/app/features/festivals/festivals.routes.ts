import { Routes } from '@angular/router';

export const FESTIVALS_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./liste-festivals/liste-festivals').then((m) => m.ListeFestivals) },
];
