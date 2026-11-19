import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';
import { Festival, Liste } from '../../core/models/api.types';

/** État des festivals : signaux en lecture seule, chargés depuis GET /api/v1/festivals. */

@Injectable({ providedIn: 'root' })
export class FestivalService {
  private readonly http = inject(HttpClient);

  private readonly _festivals = signal<Festival[]>([]);
  private readonly _chargement = signal(false);
  private readonly _erreur = signal<string | null>(null);

  readonly festivals = this._festivals.asReadonly();
  readonly chargement = this._chargement.asReadonly();
  readonly erreur = this._erreur.asReadonly();

  charger(): void {
    this._chargement.set(true);
    this._erreur.set(null);
    this.http
      .get<Liste<Festival>>('/api/v1/festivals')
      .pipe(finalize(() => this._chargement.set(false)))
      .subscribe({
        next: (liste) => this._festivals.set(liste.elements),
        error: () => this._erreur.set('La liste des festivals n’a pas pu être chargée. Vérifiez votre connexion, puis réessayez.'),
      });
  }
}
