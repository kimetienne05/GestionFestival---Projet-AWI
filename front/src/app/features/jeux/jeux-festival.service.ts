import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Subscription, finalize } from 'rxjs';
import { JeuFestival, Liste } from '../../core/models/api.types';

export type ColonneTri = 'nom' | 'auteur' | 'editeur' | 'zone';

export interface CriteresJeuxFestival {
  festivalId: number;
  page: number;
  tri: ColonneTri;
  ordre: 'asc' | 'desc';
}

/** Taille de page de la liste : celle par défaut de l'API (DAT, section 4.3). */
export const TAILLE_PAGE = 25;

/** Jeux d'un festival, chargés page par page depuis GET /api/v1/festivals/:id/jeux. */
@Injectable({ providedIn: 'root' })
export class JeuxFestivalService {
  private readonly http = inject(HttpClient);

  private readonly _jeux = signal<JeuFestival[]>([]);
  private readonly _total = signal(0);
  private readonly _chargement = signal(false);
  private readonly _erreur = signal<string | null>(null);
  private criteres?: CriteresJeuxFestival;
  private requete?: Subscription;

  readonly jeux = this._jeux.asReadonly();
  readonly total = this._total.asReadonly();
  readonly chargement = this._chargement.asReadonly();
  readonly erreur = this._erreur.asReadonly();

  /** Charge une page ; sans critères, recharge la dernière page demandée. */
  charger(criteres: CriteresJeuxFestival | undefined = this.criteres): void {
    if (!criteres) return;
    // Autre festival : ne pas laisser à l'écran les jeux du précédent.
    if (criteres.festivalId !== this.criteres?.festivalId) this.vider();
    this.criteres = criteres;

    // Une réponse plus ancienne ne doit pas écraser la page demandée en dernier.
    this.requete?.unsubscribe();
    this._chargement.set(true);
    this._erreur.set(null);
    this.requete = this.http
      .get<Liste<JeuFestival>>(`/api/v1/festivals/${criteres.festivalId}/jeux`, {
        params: {
          page: criteres.page,
          taille: TAILLE_PAGE,
          tri: criteres.tri,
          ordre: criteres.ordre,
        },
      })
      .pipe(finalize(() => this._chargement.set(false)))
      .subscribe({
        next: (liste) => {
          this._jeux.set(liste.elements);
          this._total.set(liste.total);
        },
        error: () => {
          this.vider();
          this._erreur.set(
            'Les jeux n’ont pas pu être chargés. Vérifiez votre connexion, puis réessayez.',
          );
        },
      });
  }

  private vider(): void {
    this._jeux.set([]);
    this._total.set(0);
  }
}