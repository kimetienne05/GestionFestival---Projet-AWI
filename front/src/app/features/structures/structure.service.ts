import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, finalize, tap } from 'rxjs';
import {
  Contact,
  ContactSaisi,
  Liste,
  Structure,
  StructureSaisie,
} from '../../core/models/api.types';

/** État des structures : signaux en lecture seule, chargés depuis GET /api/v1/structures. */

@Injectable({ providedIn: 'root' })
export class StructureService {
  private readonly http = inject(HttpClient);

  private readonly _structures = signal<Structure[]>([]);
  private readonly _chargement = signal(false);
  private readonly _erreur = signal<string | null>(null);

  readonly structures = this._structures.asReadonly();
  readonly chargement = this._chargement.asReadonly();
  readonly erreur = this._erreur.asReadonly();

  /**
   * Toutes les structures (membre) ; le tri, la recherche et le filtre par rôle se font à l'affichage.
   * L'API pagine par 25 par défaut : on demande sa taille maximale (500) pour tout avoir d'un coup.
   */

  charger(): void {
    this._chargement.set(true);
    this._erreur.set(null);
    this.http
      .get<Liste<Structure>>('/api/v1/structures', { params: { taille: 500 } })
      .pipe(finalize(() => this._chargement.set(false)))
      .subscribe({
        next: (liste) => this._structures.set(liste.elements),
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
