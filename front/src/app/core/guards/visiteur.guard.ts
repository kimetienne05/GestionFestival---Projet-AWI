import { inject } from '@angular/core';
import { CanMatchFn } from '@angular/router';
import { SessionService } from '../services/session.service';

/** Route réservée à l'affichage du visiteur ; un compte connecté passe à la route suivante. */
export const visiteurGuard: CanMatchFn = () => !inject(SessionService).estConnecte();
