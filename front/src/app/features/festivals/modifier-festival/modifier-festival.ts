import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, numberAttribute, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ErreurApi, FestivalDetaille, FestivalModifie } from '../../../core/models/api.types';
import { FestivalService } from '../festival.service';
import { MONTANT, versMontant } from '../montants';

/** La date de fin ne précède pas la date de début (les dates AAAA-MM-JJ se comparent comme du texte). */
function datesDansLOrdre(groupe: AbstractControl): ValidationErrors | null {
  const debut = groupe.get('dateDebut')?.value as string;
  const fin = groupe.get('dateFin')?.value as string;
  return debut && fin && fin < debut ? { datesInversees: true } : null;
}

/**
 * Modification d'un festival (BF1, administrateur) : informations et paramètres.
 * Les zones tarifaires se modifient sur leur propre page. La sécurité est vérifiée par l'API.
 */
@Component({
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './modifier-festival.html',
})
export class ModifierFestivalPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly routeur = inject(Router);
  private readonly service = inject(FestivalService);

  /** :id de l'URL (withComponentInputBinding). */
  readonly id = input.required({ transform: numberAttribute });

  protected readonly festival = signal<FestivalDetaille | null>(null);
  protected readonly chargement = signal(true);
  protected readonly erreurChargement = signal<string | null>(null);
  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly archivage = signal(false);
  protected readonly suppression = signal(false);

  protected readonly formulaire = this.fb.group(
    {
      nom: ['', [Validators.required, Validators.maxLength(120)]],
      lieu: ['', [Validators.required, Validators.maxLength(120)]],
      dateDebut: ['', Validators.required],
      dateFin: ['', Validators.required],
      surfaceTotaleM2: this.fb.control<number | null>(null, [
        Validators.required,
        Validators.min(1),
        Validators.pattern(/^\d+$/),
        (ctrl: AbstractControl) => this.surfaceSuffisante(ctrl),
      ]),
      tailleTableM2: this.fb.control<number | null>(4, [
        Validators.required,
        Validators.min(0.5),
        Validators.max(99),
      ]),
      // Tous les festivals ne proposent pas de repas aux exposants : sans repas, prixRepas vaut null.
      proposeRepas: this.fb.control(false),
      prixRepas: this.fb.control({ value: '', disabled: true }, [
        Validators.required,
        Validators.pattern(MONTANT),
      ]),
    },
    { validators: datesDansLOrdre },
  );

  private readonly valeurs = toSignal(this.formulaire.valueChanges, {
    initialValue: this.formulaire.getRawValue(),
  });

  protected readonly repas = computed(() => !!this.valeurs().proposeRepas);

  /** Tables que la surface permet au plus, pour comparaison (Q25, à confirmer avec le client). */
  protected readonly tablesSelonSurface = computed(() => {
    const surface = Number(this.valeurs().surfaceTotaleM2);
    const taille = Number(this.valeurs().tailleTableM2);
    return surface > 0 && taille > 0 ? Math.floor(surface / taille) : null;
  });

  /** Tables déjà prises par des réservations actives (capacité moins tables restantes, par zone). */
  protected readonly tablesReservees = computed(
    () =>
      this.festival()?.zones.reduce((total, z) => total + z.capacite - z.tablesRestantes, 0) ?? 0,
  );

  /**
   * Surface que les réservations occupent déjà : la surface ne peut pas descendre en dessous
   * (règle « Limite de commande » ; l'API le vérifie aussi).
   */
  protected readonly surfaceMinimale = computed(() => {
    const f = this.festival();
    return f ? Math.ceil(this.tablesReservees() * f.tailleTableM2 - 1e-9) : 0;
  });

  /** Somme des capacités des zones tarifaires, pour comparaison avec la surface. */
  protected readonly capaciteZones = computed(
    () => this.festival()?.zones.reduce((total, z) => total + z.capacite, 0) ?? 0,
  );

  constructor() {
    // Au changement de festival, la requête précédente est annulée : elle n'écrase pas la nouvelle.
    effect((nettoyer) => {
      const requete = this.charger(this.id());
      nettoyer(() => requete.unsubscribe());
    });
    this.formulaire.controls.proposeRepas.valueChanges.subscribe((oui) => {
      if (oui) this.formulaire.controls.prixRepas.enable();
      else this.formulaire.controls.prixRepas.disable();
    });
  }

  private charger(id: number): Subscription {
    this.chargement.set(true);
    this.erreurChargement.set(null);
    this.erreur.set(null);
    return this.service.detail(id).subscribe({
      next: (f) => {
        this.festival.set(f);
        this.formulaire.reset({
          nom: f.nom,
          lieu: f.lieu,
          dateDebut: f.dateDebut,
          dateFin: f.dateFin,
          surfaceTotaleM2: f.surfaceTotaleM2,
          tailleTableM2: f.tailleTableM2,
          proposeRepas: f.prixRepas !== null,
          prixRepas: f.prixRepas?.replace('.', ',') ?? '',
        });
        // Des tables sont réservées : leurs m² ont été convertis avec cette taille, elle ne change plus.
        const taille = this.formulaire.controls.tailleTableM2;
        if (this.tablesReservees() > 0) taille.disable();
        else taille.enable();
        this.formulaire.controls.surfaceTotaleM2.updateValueAndValidity();
        this.chargement.set(false);
      },
      error: (reponse: HttpErrorResponse) => {
        this.chargement.set(false);
        this.erreurChargement.set(
          reponse.status === 404
            ? 'Ce festival n’existe pas.'
            : 'Le festival n’a pas pu être chargé. Réessayez dans quelques instants.',
        );
      },
    });
  }

  /** La surface couvre l'espace déjà réservé. */
  private surfaceSuffisante(ctrl: AbstractControl): ValidationErrors | null {
    // Appelé avant l'initialisation des signaux, à la construction du formulaire.
    const minimum = this.surfaceMinimale?.() ?? 0;
    const surface = Number(ctrl.value);
    return ctrl.value !== null && surface < minimum ? { surfaceInsuffisante: minimum } : null;
  }

  /** Un champ touché et invalide : affiche son message. */
  protected invalide(chemin: string): boolean {
    const ctrl = this.formulaire.get(chemin);
    return !!ctrl && ctrl.enabled && ctrl.invalid && ctrl.touched;
  }

  /** Archive ou désarchive le festival : simple étiquette, il reste visible et modifiable. */
  basculerArchivage(): void {
    const f = this.festival();
    if (!f) return;
    this.archivage.set(true);
    this.erreur.set(null);
    this.service.changerArchivage(f.id, !f.estArchive).subscribe({
      next: (modifie) => {
        this.festival.set(modifie);
        this.archivage.set(false);
      },
      error: (reponse: HttpErrorResponse) => {
        this.archivage.set(false);
        this.erreur.set(this.messagePour(reponse));
      },
    });
  }

  /** Supprime le festival après confirmation ; l'API refuse (409) s'il a des dossiers de réservation. */
  supprimer(): void {
    const f = this.festival();
    if (!f) return;
    const question = `Supprimer définitivement le festival « ${f.nom} » et ses zones ?`;
    if (!confirm(question)) return;
    this.suppression.set(true);
    this.erreur.set(null);
    this.service.supprimer(f.id).subscribe({
      next: () => void this.routeur.navigateByUrl('/festivals'),
      error: (reponse: HttpErrorResponse) => {
        this.suppression.set(false);
        this.erreur.set(
          this.messagePour(reponse, 'La suppression a échoué. Réessayez dans quelques instants.'),
        );
      },
    });
  }

  enregistrer(): void {
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      this.erreur.set('Certains champs sont à corriger.');
      return;
    }
    this.envoi.set(true);
    this.erreur.set(null);

    this.service.modifier(this.id(), this.versRequete()).subscribe({
      next: () => void this.routeur.navigateByUrl('/festivals'),
      error: (reponse: HttpErrorResponse) => {
        this.envoi.set(false);
        this.erreur.set(this.messagePour(reponse));
      },
    });
  }

  /** Corps de PUT /festivals/:id, au format de l'API. */
  private versRequete(): FestivalModifie {
    const v = this.formulaire.getRawValue();
    return {
      nom: v.nom.trim(),
      lieu: v.lieu.trim(),
      dateDebut: v.dateDebut,
      dateFin: v.dateFin,
      surfaceTotaleM2: Number(v.surfaceTotaleM2),
      tailleTableM2: Number(v.tailleTableM2),
      prixRepas: v.proposeRepas ? versMontant(v.prixRepas) : null,
    };
  }

  private messagePour(
    reponse: HttpErrorResponse,
    parDefaut = 'L’enregistrement a échoué. Réessayez dans quelques instants.',
  ): string {
    if (reponse.status === 0)
      return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
    const corps = reponse.error as ErreurApi | null;
    if (corps?.code === 'NOM_DEJA_UTILISE')
      return 'Un autre festival porte déjà ce nom : choisissez-en un autre.';
    if (corps?.code === 'FESTIVAL_RESERVE')
      return 'Ce festival a des dossiers de réservation : il ne peut pas être supprimé. Vous pouvez l’archiver.';
    if (reponse.status === 403)
      return 'Seul un administrateur peut modifier ou supprimer un festival.';
    if (reponse.status === 404) return 'Ce festival n’existe plus.';
    if ((reponse.status === 400 || reponse.status === 409) && corps?.message) return corps.message;
    return parDefaut;
  }
}
