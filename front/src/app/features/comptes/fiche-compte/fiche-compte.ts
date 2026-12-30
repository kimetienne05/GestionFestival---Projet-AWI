import { Component, computed, effect, inject, input, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { Compte, CompteModifie, NOMS_NIVEAUX, Niveau } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { CompteService, messageErreurCompte } from '../compte.service';

/** bcrypt ignore ce qui dépasse 72 octets : même limite que l'API. */
function auPlus72Octets(ctrl: AbstractControl): ValidationErrors | null {
  return new TextEncoder().encode(ctrl.value as string).length > 72 ? { tropLong: true } : null;
}

const NIVEAUX: readonly Niveau[] = [1, 2, 3, 4, 5];

/**
 * Fiche d'un compte (UC9, administrateur) : création (/comptes/nouveau), modification,
 * désactivation et réactivation (/comptes/:id). Les droits et la règle du dernier administrateur sont vérifiés par l'API.
 */
@Component({
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './fiche-compte.html',
})
export class FicheCompte {
  private readonly routeur = inject(Router);
  private readonly service = inject(CompteService);
  private readonly session = inject(SessionService);

  /** :id de l'URL (withComponentInputBinding) ; absent sur /comptes/nouveau. */
  readonly id = input<string>();

  protected readonly niveaux = NIVEAUX.map((valeur) => ({ valeur, nom: NOMS_NIVEAUX[valeur] }));

  protected readonly estCreation = computed(() => this.id() === undefined);
  protected readonly compte = signal<Compte | null>(null);
  /** Son propre compte : le jeton garde les anciens droits, il faudra donc se reconnecter. */
  protected readonly estMonCompte = computed(
    () => this.compte() !== null && this.compte()?.id === this.session.profil()?.id,
  );

  protected readonly chargement = signal(false);
  protected readonly erreurChargement = signal<string | null>(null);
  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly succes = signal<string | null>(null);
  protected readonly motDePasseVisible = signal(false);

  protected readonly formulaire = inject(FormBuilder).nonNullable.group({
    login: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(60)]],
    motDePasse: ['', [Validators.required, Validators.minLength(12), auPlus72Octets]],
    niveau: [1 as Niveau],
    estTresorier: [false],
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (id === undefined) return;
      // Le mot de passe se choisit à la création seulement.
      this.formulaire.controls.motDePasse.disable();
      this.charger(Number(id));
    });
  }

  private charger(id: number): void {
    this.chargement.set(true);
    this.erreurChargement.set(null);
    this.service.detail(id).subscribe({
      next: (compte) => {
        this.chargement.set(false);
        this.afficher(compte);
      },
      error: (erreur: unknown) => {
        this.chargement.set(false);
        this.erreurChargement.set(messageErreurCompte(erreur));
      },
    });
  }

  private afficher(compte: Compte): void {
    this.compte.set(compte);
    const { login, niveau, estTresorier } = compte;
    this.formulaire.reset({ login, niveau, estTresorier });
  }

  protected invalide(champ: 'login' | 'motDePasse'): boolean {
    const ctrl = this.formulaire.controls[champ];
    return ctrl.invalid && ctrl.touched;
  }

  enregistrer(): void {
    if (this.envoi()) return;
    this.succes.set(null);
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      this.erreur.set('Certains champs sont à corriger.');
      return;
    }
    this.envoi.set(true);
    this.erreur.set(null);

    const { login, motDePasse, niveau, estTresorier } = this.formulaire.getRawValue();
    const saisie: CompteModifie = { login: login.trim(), niveau, estTresorier };
    const existant = this.compte();
    const requete = existant
      ? this.service.modifier(existant.id, saisie)
      : this.service.creer({ ...saisie, motDePasse });

    requete.subscribe({
      next: (compte) => {
        this.envoi.set(false);
        if (!existant) {
          void this.routeur.navigate(['/comptes']);
        } else if (this.estMonCompte()) {
          this.seReconnecter();
        } else {
          this.afficher(compte);
          this.succes.set('Les modifications sont enregistrées.');
        }
      },
      error: (erreur: unknown) => this.echouer(erreur),
    });
  }

  desactiver(): void {
    const compte = this.compte();
    if (!compte || this.envoi()) return;
    if (!confirm(`Désactiver le compte « ${compte.login} » ? Il ne pourra plus se connecter.`))
      return;
    this.changerEtat(this.service.desactiver(compte.id), 'Le compte est désactivé.');
  }

  reactiver(): void {
    const compte = this.compte();
    if (!compte || this.envoi()) return;
    this.changerEtat(this.service.reactiver(compte.id), 'Le compte est réactivé.');
  }

  private changerEtat(requete: Observable<Compte>, message: string): void {
    this.envoi.set(true);
    this.succes.set(null);
    this.erreur.set(null);
    requete.subscribe({
      next: (compte) => {
        this.envoi.set(false);
        // Les champs en cours de saisie sont gardés : seul l'état du compte est enregistré.
        this.compte.set(compte);
        this.succes.set(message);
      },
      error: (erreur: unknown) => this.echouer(erreur),
    });
  }

  private echouer(erreur: unknown): void {
    this.envoi.set(false);
    this.erreur.set(messageErreurCompte(erreur));
  }

  private seReconnecter(): void {
    this.session.deconnecter().subscribe(() => void this.routeur.navigate(['/connexion']));
  }
}
