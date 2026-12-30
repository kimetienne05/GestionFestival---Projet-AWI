import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, finalize, tap } from 'rxjs';
import {
  Festival,
  FestivalDetaille,
  FestivalModifie,
  Liste,
  NouveauFestival,
  NouvelleZone,
  NouvelleZonePlan,
  ZonePlan,
  ZoneTarifaire,
} from '../../core/models/api.types';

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
        error: () =>
          this._erreur.set(
            'La liste des festivals n’a pas pu être chargée. Vérifiez votre connexion, puis réessayez.',
          ),
      });
  }

  /** Crée un festival (administrateur), puis recharge la liste pour qu'il y apparaisse. */
  creer(donnees: NouveauFestival): Observable<Festival> {
    return this.http.post<Festival>('/api/v1/festivals', donnees).pipe(tap(() => this.charger()));
  }

  /** Détail d'un festival, avec ses paramètres (compte connecté). */
  detail(id: number): Observable<FestivalDetaille> {
    return this.http.get<FestivalDetaille>(`/api/v1/festivals/${id}`);
  }

  /** Modifie un festival (administrateur), puis recharge la liste pour mettre sa carte à jour. */
  modifier(id: number, donnees: FestivalModifie): Observable<FestivalDetaille> {
    return this.http
      .put<FestivalDetaille>(`/api/v1/festivals/${id}`, donnees)
      .pipe(tap(() => this.charger()));
  }

  /** Archive ou désarchive un festival (administrateur), puis recharge la liste. */
  changerArchivage(id: number, estArchive: boolean): Observable<FestivalDetaille> {
    return this.http
      .patch<FestivalDetaille>(`/api/v1/festivals/${id}/archivage`, { estArchive })
      .pipe(tap(() => this.charger()));
  }

  /** Supprime un festival sans réservation (administrateur) ; l'API répond 409 sinon. */
  supprimer(id: number): Observable<void> {
    return this.http.delete<void>(`/api/v1/festivals/${id}`).pipe(tap(() => this.charger()));
  }

  /** Zones tarifaires d'un festival, avec prix (compte connecté). */
  zones(festivalId: number): Observable<ZoneTarifaire[]> {
    return this.http.get<ZoneTarifaire[]>(`/api/v1/festivals/${festivalId}/zones-tarifaires`);
  }

  /** Ajoute une zone (administrateur) ; la liste des cartes est rechargée. */
  ajouterZone(festivalId: number, zone: NouvelleZone): Observable<ZoneTarifaire> {
    return this.http
      .post<ZoneTarifaire>(`/api/v1/festivals/${festivalId}/zones-tarifaires`, zone)
      .pipe(tap(() => this.charger()));
  }

  /** Modifie une zone (administrateur) ; la liste des cartes est rechargée. */
  modifierZone(festivalId: number, zoneId: number, zone: NouvelleZone): Observable<ZoneTarifaire> {
    return this.http
      .put<ZoneTarifaire>(`/api/v1/festivals/${festivalId}/zones-tarifaires/${zoneId}`, zone)
      .pipe(tap(() => this.charger()));
  }

  /** Supprime une zone sans réservation (administrateur) ; l'API répond 409 sinon. */
  supprimerZone(festivalId: number, zoneId: number): Observable<void> {
    return this.http
      .delete<void>(`/api/v1/festivals/${festivalId}/zones-tarifaires/${zoneId}`)
      .pipe(tap(() => this.charger()));
  }

  /** Zones du plan d'un festival. Elles ne changent pas les cartes : la liste n'est pas rechargée. */
  zonesPlan(festivalId: number): Observable<ZonePlan[]> {
    return this.http.get<ZonePlan[]>(`/api/v1/festivals/${festivalId}/zones-plan`);
  }

  ajouterZonePlan(festivalId: number, zone: NouvelleZonePlan): Observable<ZonePlan> {
    return this.http.post<ZonePlan>(`/api/v1/festivals/${festivalId}/zones-plan`, zone);
  }

  modifierZonePlan(
    festivalId: number,
    zoneId: number,
    zone: NouvelleZonePlan,
  ): Observable<ZonePlan> {
    return this.http.put<ZonePlan>(`/api/v1/festivals/${festivalId}/zones-plan/${zoneId}`, zone);
  }

  /** Supprime une zone du plan sans jeu placé (administrateur) ; l'API répond 409 sinon. */
  supprimerZonePlan(festivalId: number, zoneId: number): Observable<void> {
    return this.http.delete<void>(`/api/v1/festivals/${festivalId}/zones-plan/${zoneId}`);
  }
}
