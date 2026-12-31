import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { Profil } from '../models/api.types';

/**
 * Compte connecté .
 * Le jeton est dans un cookie HttpOnly que le front ne peut pas lire :
 * on garde seulement le profil, dans un signal en lecture seule.
 */

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);
  private readonly _profil = signal<Profil | null>(null);

  readonly profil = this._profil.asReadonly();

  readonly estConnecte = computed(() => this._profil() !== null);

  /** 0 pour un visiteur sans compte. */

  readonly niveau = computed(() => this._profil()?.niveau ?? 0);

  /** Au chargement de l'application : retrouve la session si le cookie est encore valable. */

  restaurer(): Observable<void> {
    return this.http.get<Profil>('/api/v1/auth/moi').pipe(
      tap((profil) => this._profil.set(profil)),
      map(() => undefined),
      catchError(() => {
        this._profil.set(null);
        return of(undefined);
      }),
    );
  }

  /** L'API vérifie le mot de passe et pose le cookie ; on garde le profil renvoyé. */

  connecter(login: string, motDePasse: string): Observable<Profil> {
    return this.http
      .post<Profil>('/api/v1/auth/connexion', { login, motDePasse })
      .pipe(tap((profil) => this._profil.set(profil)));
  }

  /** Ressaisie du mot de passe avant une opération sensible (ADR-006) : l'API renouvelle le cookie. */

  confirmer(motDePasse: string): Observable<Profil> {
    return this.http
      .post<Profil>('/api/v1/auth/confirmation', { motDePasse })
      .pipe(tap((profil) => this._profil.set(profil)));
  }

  /** L'API efface le cookie ; on oublie le profil même si l'appel échoue. */

  deconnecter(): Observable<void> {
    return this.http.post<void>('/api/v1/auth/deconnexion', {}).pipe(
      catchError(() => of(undefined)),
      tap(() => this._profil.set(null)),
    );
  }

  /** L'API vérifie le mot de passe actuel ; la session en cours reste ouverte. */

  changerMotDePasse(motDePasseActuel: string, nouveauMotDePasse: string): Observable<void> {
    return this.http.patch<void>('/api/v1/auth/moi/mot-de-passe', {
      motDePasseActuel,
      nouveauMotDePasse,
    });
  }

  /** Appelé par l'intercepteur quand l'API répond 401 : la session n'est plus valable. */

  oublier(): void {
    this._profil.set(null);
  }
}
