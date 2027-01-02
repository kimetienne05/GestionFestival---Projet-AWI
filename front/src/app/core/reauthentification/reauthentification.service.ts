import { Injectable, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';

/** confirmee : mot de passe ressaisi ; annulee : fenêtre fermée ; expiree : la session n'est plus valable. */
export type IssueReauthentification = 'confirmee' | 'annulee' | 'expiree';

/** L'utilisateur a refusé de ressaisir son mot de passe : l'opération n'a pas eu lieu, la session reste ouverte. */
export class ReauthentificationAnnulee extends Error {}

/** Ouvre la fenêtre de ressaisie du mot de passe et prévient les requêtes qui attendent (ADR-006). */
@Injectable({ providedIn: 'root' })
export class ReauthentificationService {
  private readonly _demandee = signal(false);
  readonly demandee = this._demandee.asReadonly();

  private issue: Subject<IssueReauthentification> | null = null;

  /** Plusieurs requêtes refusées en même temps partagent la même fenêtre. */
  demander(): Observable<IssueReauthentification> {
    this.issue ??= new Subject<IssueReauthentification>();
    this._demandee.set(true);
    return this.issue.asObservable();
  }

  terminer(issue: IssueReauthentification): void {
    const enAttente = this.issue;
    this.issue = null;
    this._demandee.set(false);
    enAttente?.next(issue);
    enAttente?.complete();
  }
}
