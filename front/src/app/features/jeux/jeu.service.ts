import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { EMPTY, Observable, Subscription, expand, finalize, reduce, tap } from 'rxjs';
import { Jeu, JeuSaisi, Liste, TypeJeu } from '../../core/models/api.types';

/** Taille de page maximale acceptée par l'API. */
const TAILLE_MAX = 100;

/** Jeux d'un éditeur : signaux en lecture seule, alimentés par /api/v1/jeux. */
@Injectable({ providedIn: 'root' })
export class JeuService {
  private readonly http = inject(HttpClient);

  private readonly _jeux = signal<Jeu[]>([]);
  private readonly _chargement = signal(false);
  private readonly _erreur = signal<string | null>(null);
  private requete?: Subscription;

  readonly jeux = this._jeux.asReadonly();
  readonly chargement = this._chargement.asReadonly();
  readonly erreur = this._erreur.asReadonly();

  /**
   * Charge tous les jeux d'un éditeur, page après page : le tri se fait ensuite dans le navigateur,
   * il doit donc porter sur la liste complète.
   */
  charger(editeurId: number): void {
    const page = (numero: number) =>
      this.http.get<Liste<Jeu>>('/api/v1/jeux', {
        params: { editeur: editeurId, page: numero, taille: TAILLE_MAX },
      });

    this.requete?.unsubscribe();
    this._jeux.set([]);
    this._chargement.set(true);
    this._erreur.set(null);
    this.requete = page(1)
      .pipe(
        expand((liste, i) =>
          liste.elements.length > 0 && (i + 1) * TAILLE_MAX < liste.total ? page(i + 2) : EMPTY,
        ),
        reduce((jeux: Jeu[], liste) => jeux.concat(liste.elements), []),
        finalize(() => this._chargement.set(false)),
      )
      .subscribe({
        next: (jeux) => this._jeux.set(jeux),
        error: () =>
          this._erreur.set('La liste des jeux n’a pas pu être chargée. Réessayez plus tard.'),
      });
  }

  types(): Observable<TypeJeu[]> {
    return this.http.get<TypeJeu[]>('/api/v1/types-jeu');
  }

  /** Crée un jeu et l'ajoute à la liste. */
  creer(jeu: JeuSaisi): Observable<Jeu> {
    return this.http
      .post<Jeu>('/api/v1/jeux', jeu)
      .pipe(tap((cree) => this._jeux.update((jeux) => [...jeux, cree])));
  }

  /** Supprime un jeu et le retire de la liste. */
  supprimer(id: number): Observable<void> {
    return this.http
      .delete<void>(`/api/v1/jeux/${id}`)
      .pipe(tap(() => this._jeux.update((jeux) => jeux.filter((j) => j.id !== id))));
  }
}
