import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ErreurApi } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { OeilMotDePasse } from '../../../shared/oeil-mot-de-passe/oeil-mot-de-passe';

/** Messages affichés selon le code renvoyé par l'API (back/src/erreurs.ts, gestion-erreurs.ts). */

const MESSAGES: Record<string, string> = {
  IDENTIFIANTS_INVALIDES: 'Identifiant ou mot de passe incorrect.',
  TROP_DE_TENTATIVES: 'Trop de tentatives de connexion. Attendez une minute avant de réessayer.',
  DONNEES_INVALIDES: 'Renseignez votre identifiant et votre mot de passe.',
};

/** Page de connexion. */

@Component({
  imports: [ReactiveFormsModule, OeilMotDePasse],
  templateUrl: './connexion.html',
})
export class Connexion {
  private readonly session = inject(SessionService);
  private readonly routeur = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly formulaire = inject(FormBuilder).nonNullable.group({
    login: ['', [Validators.required, Validators.maxLength(60)]],
    motDePasse: ['', [Validators.required, Validators.maxLength(200)]],
  });

  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);

  connecter(): void {
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      return;
    }
    const { login, motDePasse } = this.formulaire.getRawValue();
    this.envoi.set(true);
    this.erreur.set(null);

    this.session.connecter(login.trim(), motDePasse).subscribe({
      next: () => void this.routeur.navigateByUrl(this.pageDeRetour()),
      error: (reponse: HttpErrorResponse) => {
        this.envoi.set(false);
        this.formulaire.controls.motDePasse.reset();
        this.erreur.set(messagePour(reponse));
      },
    });
  }

  /** Page demandée avant la connexion, si c'est bien une page de l'application. */

  private pageDeRetour(): string {
    const retour = this.route.snapshot.queryParamMap.get('retour');
    return retour && retour.startsWith('/') && !retour.startsWith('//') ? retour : '/festivals';
  }
}

function messagePour(reponse: HttpErrorResponse): string {
  if (reponse.status === 0)
    return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
  const code = (reponse.error as ErreurApi | null)?.code;
  return (code && MESSAGES[code]) ?? 'La connexion a échoué. Réessayez dans quelques instants.';
}
