import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subscription, finalize, tap } from 'rxjs';
import {
  Contact,
  ContactSaisi,
  Liste,
  Structure,
  StructureSaisie,
} from '../../core/models/api.types';

/** Rôle d'une structure, tel que filtré dans la liste (ADR-011 : rôles cumulables). */
export type Role = 'editeur' | 'distributeur' | 'exposant';

/** Colonnes triables de la liste. */
export type ColonneTri = 'nom' | 'ville';

/**
 * Critères de GET /api/v1/structures, selon les conventions du DAT (section 4.3) :
 * ?page=1&taille=25&tri=nom&ordre=asc, plus les filtres nommés role et recherche.
 */
export interface CriteresStructures {
  page: number;
  taille: number;
  tri: ColonneTri;
  ordre: 'asc' | 'desc';
  role: Role | null;
  recherche: string;
}

/** Taille de page de la liste : celle par défaut de l'API (DAT, section 4.3). */
export const TAILLE_PAGE = 25;

export const CRITERES_PAR_DEFAUT: CriteresStructures = {
  page: 1,
  taille: TAILLE_PAGE,
  tri: 'nom',
  ordre: 'asc',
  role: null,
  recherche: '',
};

/** État des structures : signaux en lecture seule, chargés page par page depuis GET /api/v1/structures. */

@Injectable({ providedIn: 'root' })
export class StructureService {
  private readonly http = inject(HttpClient);

  private readonly _structures = signal<Structure[]>([]);
  private readonly _total = signal(0);
  private readonly _chargement = signal(false);
  private readonly _erreur = signal<string | null>(null);
  /** Derniers critères demandés, pour recharger la même page après une création ou une modification. */
  private criteres: CriteresStructures = CRITERES_PAR_DEFAUT;
  private requete?: Subscription;

  /** Structures de la page courante, déjà filtrées et triées par l'API. */
  readonly structures = this._structures.asReadonly();
  /** Nombre de structures qui répondent aux filtres, toutes pages confondues. */
  readonly total = this._total.asReadonly();
  readonly chargement = this._chargement.asReadonly();
  readonly erreur = this._erreur.asReadonly();

  /**
   * Charge une page de structures (membre). La pagination, le tri et les filtres se font dans l'API ;
   * sans critères, recharge la dernière page demandée.
   */
  charger(criteres: CriteresStructures = this.criteres): void {
    this.criteres = criteres;
    const params: Record<string, string | number> = {
      page: criteres.page,
      taille: criteres.taille,
      tri: criteres.tri,
      ordre: criteres.ordre,
    };
    if (criteres.role) params['role'] = criteres.role;
    const recherche = criteres.recherche.trim();
    if (recherche) params['recherche'] = recherche;

    // Une réponse plus ancienne ne doit pas écraser la page demandée en dernier.
    this.requete?.unsubscribe();
    this._chargement.set(true);
    this._erreur.set(null);
    this.requete = this.http
      .get<Liste<Structure>>('/api/v1/structures', { params })
      .pipe(finalize(() => this._chargement.set(false)))
      .subscribe({
        next: (liste) => {
          this._structures.set(liste.elements);
          this._total.set(liste.total);
        },
        error: () =>
          this._erreur.set(
            'La liste des structures n’a pas pu être chargée. Vérifiez votre connexion, puis réessayez.',
          ),
      });
  }

  /** Détail d'une structure (membre). */
  detail(id: number): Observable<Structure> {
    return this.http.get<Structure>(`/api/v1/structures/${id}`);
  }

  /** Crée une structure (commercial), puis recharge la liste. */
  creer(donnees: StructureSaisie): Observable<Structure> {
    return this.http.post<Structure>('/api/v1/structures', donnees).pipe(tap(() => this.charger()));
  }

  /** Modifie une structure (commercial), puis recharge la liste. */
  modifier(id: number, donnees: StructureSaisie): Observable<Structure> {
    return this.http
      .put<Structure>(`/api/v1/structures/${id}`, donnees)
      .pipe(tap(() => this.charger()));
  }

  /** Contacts d'une structure (commercial et trésorier). */
  contacts(structureId: number): Observable<Contact[]> {
    return this.http.get<Contact[]>(`/api/v1/structures/${structureId}/contacts`);
  }

  /** Ajoute un contact à une structure (commercial). */
  ajouterContact(structureId: number, contact: ContactSaisi): Observable<Contact> {
    return this.http.post<Contact>(`/api/v1/structures/${structureId}/contacts`, contact);
  }

  /** Modifie un contact (commercial). */
  modifierContact(
    structureId: number,
    contactId: number,
    contact: ContactSaisi,
  ): Observable<Contact> {
    return this.http.put<Contact>(
      `/api/v1/structures/${structureId}/contacts/${contactId}`,
      contact,
    );
  }

  /** Supprime un contact (commercial). */
  supprimerContact(structureId: number, contactId: number): Observable<void> {
    return this.http.delete<void>(`/api/v1/structures/${structureId}/contacts/${contactId}`);
  }
}
