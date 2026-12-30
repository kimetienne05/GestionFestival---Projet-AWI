import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subscription, finalize } from 'rxjs';
import {
  Compte,
  CompteModifie,
  ErreurApi,
  Liste,
  NouveauCompte,
} from '../../core/models/api.types';
import { ReauthentificationAnnulee } from '../../core/reauthentification/reauthentification.service';

/** Taille de page par défaut de l'API (DAT, section 4.3). */
export const TAILLE_PAGE = 25;

const URL_COMPTES = '/api/v1/utilisateurs';

/** Messages affichés selon le code renvoyé par l'API. */
const MESSAGES: Record<string, string> = {
  DERNIER_ADMINISTRATEUR:
    'C’est le dernier administrateur actif : il doit le rester. Nommez d’abord un autre administrateur.',
  LOGIN_DEJA_UTILISE: 'Ce login est déjà utilisé par un autre compte.',
};

/** Message d'une opération refusée sur un compte. */
export function messageErreurCompte(erreur: unknown): string {
  if (erreur instanceof ReauthentificationAnnulee)
    return 'Rien n’a été fait : il faut confirmer votre mot de passe pour gérer les comptes.';
  if (erreur instanceof HttpErrorResponse) {
    const corps = erreur.error as ErreurApi | null;
    if (erreur.status === 0)
      return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
    if (corps?.code && MESSAGES[corps.code]) return MESSAGES[corps.code];
    if (erreur.status === 403) return 'Seul un administrateur peut gérer les comptes.';
    if (erreur.status === 404) return 'Ce compte n’existe pas ou plus.';
    if (erreur.status === 400 && corps?.message) return corps.message;
  }
  return 'L’opération a échoué. Réessayez dans quelques instants.';
}

/** Comptes de l'application (UC9, ADR-013), chargés page par page depuis GET /api/v1/utilisateurs. */
@Injectable({ providedIn: 'root' })
export class CompteService {
  private readonly http = inject(HttpClient);

  private readonly _comptes = signal<Compte[]>([]);
  private readonly _total = signal(0);
  private readonly _chargement = signal(false);
  private readonly _erreur = signal<string | null>(null);
  private requete?: Subscription;

  readonly comptes = this._comptes.asReadonly();
  readonly total = this._total.asReadonly();
  readonly chargement = this._chargement.asReadonly();
  readonly erreur = this._erreur.asReadonly();

  charger(page: number): void {
    // Une réponse plus ancienne ne doit pas écraser la page demandée en dernier.
    this.requete?.unsubscribe();
    this._chargement.set(true);
    this._erreur.set(null);
    this.requete = this.http
      .get<Liste<Compte>>(URL_COMPTES, { params: { page, taille: TAILLE_PAGE } })
      .pipe(finalize(() => this._chargement.set(false)))
      .subscribe({
        next: (liste) => {
          this._comptes.set(liste.elements);
          this._total.set(liste.total);
        },
        error: (erreur: unknown) => this._erreur.set(messageErreurCompte(erreur)),
      });
  }

  detail(id: number): Observable<Compte> {
    return this.http.get<Compte>(`${URL_COMPTES}/${id}`);
  }

  creer(compte: NouveauCompte): Observable<Compte> {
    return this.http.post<Compte>(URL_COMPTES, compte);
  }

  modifier(id: number, compte: CompteModifie): Observable<Compte> {
    return this.http.put<Compte>(`${URL_COMPTES}/${id}`, compte);
  }

  /** Le compte ne peut plus se connecter ; son historique est gardé. */
  desactiver(id: number): Observable<Compte> {
    return this.http.patch<Compte>(`${URL_COMPTES}/${id}/desactivation`, {});
  }

  /** Le compte peut de nouveau se connecter, avec le même mot de passe et le même niveau. */
  reactiver(id: number): Observable<Compte> {
    return this.http.patch<Compte>(`${URL_COMPTES}/${id}/activation`, {});
  }
}
