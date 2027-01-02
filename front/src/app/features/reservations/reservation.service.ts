import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subscription, finalize, tap } from 'rxjs';
import {
  AnnulationReservation,
  Facture,
  FacturesReservation,
  Liste,
  ReservationComplete,
  ReservationPublique,
} from '../../core/models/api.types';

/** Colonnes triables ; le tri par statut est réservé à la forme complète (ADR-002). */
export type ColonneTri = 'exposant' | 'statut';

export interface CriteresReservations {
  festivalId: number;
  page: number;
  tri: ColonneTri;
  ordre: 'asc' | 'desc';
}

/** Taille de page de la liste : celle par défaut de l'API (DAT, section 4.3). */
export const TAILLE_PAGE = 25;

/** État des réservations d'un festival, chargées page par page depuis GET /api/v1/reservations. */
@Injectable({ providedIn: 'root' })
export class ReservationService {
  private readonly http = inject(HttpClient);

  private readonly _reservations = signal<(ReservationPublique | ReservationComplete)[]>([]);
  private readonly _total = signal(0);
  private readonly _chargement = signal(false);
  private readonly _erreur = signal<string | null>(null);
  private criteres?: CriteresReservations;
  private requete?: Subscription;

  /** Réservations de la page courante, dans l'ordre de l'API : celles à rembourser d'abord. */
  readonly reservations = this._reservations.asReadonly();
  readonly total = this._total.asReadonly();
  readonly chargement = this._chargement.asReadonly();
  readonly erreur = this._erreur.asReadonly();

  /** Charge une page ; sans critères, recharge la dernière page demandée. */
  charger(criteres: CriteresReservations | undefined = this.criteres): void {
    if (!criteres) return;
    // Autre festival : ne pas laisser à l'écran les réservations du précédent.
    if (criteres.festivalId !== this.criteres?.festivalId) this.vider();
    this.criteres = criteres;

    // Une réponse plus ancienne ne doit pas écraser la page demandée en dernier.
    this.requete?.unsubscribe();
    this._chargement.set(true);
    this._erreur.set(null);
    this.requete = this.http
      .get<Liste<ReservationPublique | ReservationComplete>>('/api/v1/reservations', {
        params: {
          festival: criteres.festivalId,
          page: criteres.page,
          taille: TAILLE_PAGE,
          tri: criteres.tri,
          ordre: criteres.ordre,
        },
      })
      .pipe(finalize(() => this._chargement.set(false)))
      .subscribe({
        next: (liste) => {
          this._reservations.set(liste.elements);
          this._total.set(liste.total);
        },
        error: () => {
          this.vider();
          this._erreur.set(
            'Les réservations n’ont pas pu être chargées. Vérifiez votre connexion, puis réessayez.',
          );
        },
      });
  }

  /** Annule une réservation et sa facture en cours (commercial), puis recharge la liste. */
  annuler(id: number): Observable<AnnulationReservation> {
    return this.http
      .patch<AnnulationReservation>(`/api/v1/reservations/${id}/annulation`, {})
      .pipe(tap(() => this.charger()));
  }

  /** Factures et avoirs d'une réservation (commercial, trésorier). */
  factures(id: number): Observable<FacturesReservation> {
    return this.http.get<FacturesReservation>(`/api/v1/reservations/${id}/factures`);
  }

  /** Note qu'une facture « à rembourser » a été remboursée (trésorier). */
  rembourser(factureId: number): Observable<Facture> {
    return this.http.patch<Facture>(`/api/v1/factures/${factureId}/remboursement`, {});
  }

  private vider(): void {
    this._reservations.set([]);
    this._total.set(0);
  }
}
