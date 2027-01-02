import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ErreurApi } from '../models/api.types';
import { SessionService } from '../services/session.service';
import { ReauthentificationService } from './reauthentification.service';

/** Fenêtre qui redemande le mot de passe avant une opération sensible (ADR-006). */
@Component({
  selector: 'app-reauthentification',
  imports: [ReactiveFormsModule],
  templateUrl: './reauthentification.html',
})
export class Reauthentification {
  private readonly session = inject(SessionService);
  private readonly service = inject(ReauthentificationService);
  private readonly dialogue = viewChild.required<ElementRef<HTMLDialogElement>>('dialogue');

  protected readonly formulaire = inject(FormBuilder).nonNullable.group({
    motDePasse: ['', [Validators.required, Validators.maxLength(200)]],
  });
  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);

  constructor() {
    effect(() => {
      const dialogue = this.dialogue().nativeElement;
      if (this.service.demandee()) {
        this.formulaire.reset();
        this.erreur.set(null);
        // showModal et close sont absents de l'environnement des tests (jsdom).
        dialogue.showModal?.();
      } else {
        dialogue.close?.();
      }
    });
  }

  /** Bouton Annuler ou touche Échap. */
  annuler(): void {
    this.service.terminer('annulee');
  }

  confirmer(): void {
    if (this.envoi()) return;
    if (this.formulaire.invalid) {
      this.erreur.set('Saisissez votre mot de passe.');
      return;
    }
    this.envoi.set(true);
    this.erreur.set(null);
    this.session.confirmer(this.formulaire.getRawValue().motDePasse).subscribe({
      next: () => {
        this.envoi.set(false);
        this.service.terminer('confirmee');
      },
      error: (reponse: HttpErrorResponse) => {
        this.envoi.set(false);
        const code = (reponse.error as ErreurApi | null)?.code;
        if (code === 'IDENTIFIANTS_INVALIDES') {
          this.erreur.set('Mot de passe incorrect.');
        } else if (reponse.status === 401) {
          this.service.terminer('expiree');
        } else if (reponse.status === 429) {
          this.erreur.set('Trop de tentatives. Attendez une minute avant de réessayer.');
        } else {
          this.erreur.set('La vérification a échoué. Réessayez dans quelques instants.');
        }
      },
    });
  }
}
