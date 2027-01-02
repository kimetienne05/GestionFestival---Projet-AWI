import { Routes } from '@angular/router';

/** Tout compte : l'API envoie la forme complète ou publique selon le rôle (ADR-002, annexe C). */
export const RESERVATIONS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./liste-reservations/liste-reservations').then((m) => m.ListeReservations),
  },
];
