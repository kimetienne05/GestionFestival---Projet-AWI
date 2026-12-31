import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ErreurApi } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { OeilMotDePasse } from '../../../shared/oeil-mot-de-passe/oeil-mot-de-passe';

/** bcrypt ignore ce qui dépasse 72 octets : même limite que l'API. */
function auPlus72Octets(ctrl: AbstractControl): ValidationErrors | null {
  return new TextEncoder().encode(ctrl.value as string).length > 72 ? { tropLong: true } : null;
}

/** La confirmation est identique au nouveau mot de passe. */
function memeMotDePasse(groupe: AbstractControl): ValidationErrors | null {
  return groupe.get('nouveau')?.value === groupe.get('confirmation')?.value
    ? null
    : { confirmationDifferente: true };
}

/** Messages affichés selon le code renvoyé par l'API. */
const MESSAGES: Record<string, string> = {
  IDENTIFIANTS_INVALIDES: 'Le mot de passe actuel est incorrect.',
  TROP_DE_TENTATIVES: 'Trop de tentatives. Attendez une minute avant de réessayer.',
};

/** Changement de son propre mot de passe, ouvert à tout compte connecté. */
@Component({
  imports: [ReactiveFormsModule, OeilMotDePasse, RouterLink],
  templateUrl: './changer-mot-de-passe.html',
})
export class ChangerMotDePasse {
  protected readonly session = inject(SessionService);

  protected readonly formulaire = inject(FormBuilder).nonNullable.group(
    {
      actuel: ['', [Validators.required, Validators.maxLength(200)]],
      nouveau: ['', [Validators.required, Validators.minLength(12), auPlus72Octets]],
      confirmation: ['', Validators.required],
    },
    { validators: memeMotDePasse },
  );

  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly reussite = signal(false);

  protected invalide(champ: 'actuel' | 'nouveau' | 'confirmation'): boolean {
    const ctrl = this.formulaire.controls[champ];
    const different =
      champ === 'confirmation' && this.formulaire.hasError('confirmationDifferente');
    return ctrl.touched && (ctrl.invalid || different);
  }

  enregistrer(): void {
    this.reussite.set(false);
    this.erreur.set(null);
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      return;
    }
    const { actuel, nouveau } = this.formulaire.getRawValue();
    this.envoi.set(true);

    this.session.changerMotDePasse(actuel, nouveau).subscribe({
      next: () => {
        this.envoi.set(false);
        this.formulaire.reset();
        this.reussite.set(true);
      },
      error: (reponse: HttpErrorResponse) => {
        this.envoi.set(false);
        this.erreur.set(messagePour(reponse));
      },
    });
  }
}

function messagePour(reponse: HttpErrorResponse): string {
  if (reponse.status === 0)
    return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
  const code = (reponse.error as ErreurApi | null)?.code;
  return (code && MESSAGES[code]) ?? 'Le changement a échoué. Réessayez dans quelques instants.';
}
