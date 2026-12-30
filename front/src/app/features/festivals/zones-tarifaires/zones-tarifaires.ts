import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, numberAttribute, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ErreurApi, ZoneTarifaire } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { FestivalService } from '../festival.service';
import { MONTANT, prixM2ParDefaut, versMontant } from '../montants';

/**
 * Zones tarifaires d'un festival (notes du client : « liste des zones tarifaires, ajouter une zone,
 * en supprimer une si aucune réservation de tables dans cette zone »).
 * Lecture : compte connecté ; ajout et suppression : administrateur. L'API vérifie les droits
 * et refuse (409) la suppression d'une zone réservée.
 */
@Component({
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './zones-tarifaires.html',
})
export class ZonesTarifairesPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly service = inject(FestivalService);
  protected readonly session = inject(SessionService);

  /** :id de l'URL (withComponentInputBinding). */
  readonly id = input.required({ transform: numberAttribute });

  protected readonly zones = signal<ZoneTarifaire[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly envoi = signal(false);

  protected readonly admin = computed(() => this.session.niveau() >= 5);
  protected readonly festival = computed(() =>
    this.service.festivals().find((f) => f.id === this.id()),
  );

  protected readonly formulaire = this.fb.group({
    nom: ['', [Validators.required, Validators.maxLength(40)]],
    capacite: this.fb.control<number | null>(null, [
      Validators.required,
      Validators.min(1),
      Validators.pattern(/^\d+$/),
    ]),
    prixTable: ['', [Validators.required, Validators.pattern(MONTANT)]],
    prixM2: ['', [Validators.required, Validators.pattern(MONTANT)]],
  });

  /** Zone en cours de modification (administrateur), ou null. */
  protected readonly enEdition = signal<ZoneTarifaire | null>(null);

  /** Tables déjà prises dans la zone modifiée : sa capacité ne descend pas en dessous. */
  protected readonly capaciteMinimale = computed(() => {
    const z = this.enEdition();
    return z ? z.capacite - z.tablesRestantes : 0;
  });

  protected readonly edition = this.fb.group({
    nom: ['', [Validators.required, Validators.maxLength(40)]],
    capacite: this.fb.control<number | null>(null, [
      Validators.required,
      Validators.min(1),
      Validators.pattern(/^\d+$/),
      (ctrl: AbstractControl) => this.capaciteSuffisante(ctrl),
    ]),
    prixTable: ['', [Validators.required, Validators.pattern(MONTANT)]],
    prixM2: ['', [Validators.required, Validators.pattern(MONTANT)]],
    remisePrecommandePct: this.fb.control<number | null>(0, [
      Validators.required,
      Validators.min(0),
      Validators.max(100),
    ]),
    dateLimiteRemise: [''],
  });

  constructor() {
    if (this.service.festivals().length === 0) this.service.charger(); // pour le nom du festival
    // Au changement de festival, la requête précédente est annulée : elle n'écrase pas la nouvelle.
    effect((nettoyer) => {
      const requete = this.charger(this.id());
      nettoyer(() => requete.unsubscribe());
    });
    // Prix au m² proposé (prix de la table / 4,5) tant qu'il n'a pas été modifié à la main.
    const { prixTable, prixM2 } = this.formulaire.controls;
    prixTable.valueChanges.subscribe((prix) => {
      if (!prixM2.dirty) prixM2.setValue(prixM2ParDefaut(prix));
    });
  }

  private charger(festivalId: number): Subscription {
    this.chargement.set(true);
    this.zones.set([]);
    this.enEdition.set(null);
    this.formulaire.reset(); // sinon la zone saisie serait ajoutée à l'autre festival
    this.erreur.set(null);
    return this.service.zones(festivalId).subscribe({
      next: (zones) => {
        this.zones.set(zones);
        this.chargement.set(false);
      },
      error: (reponse: HttpErrorResponse) => {
        this.chargement.set(false);
        this.erreur.set(
          reponse.status === 404
            ? 'Ce festival n’existe pas.'
            : 'Les zones n’ont pas pu être chargées. Réessayez dans quelques instants.',
        );
      },
    });
  }

  protected invalide(nom: 'nom' | 'capacite' | 'prixTable' | 'prixM2'): boolean {
    const ctrl = this.formulaire.controls[nom];
    return ctrl.invalid && ctrl.touched;
  }

  ajouter(): void {
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      return;
    }
    const v = this.formulaire.getRawValue();
    this.envoi.set(true);
    this.erreur.set(null);
    this.service
      .ajouterZone(this.id(), {
        nom: v.nom.trim(),
        capacite: Number(v.capacite),
        prixTable: versMontant(v.prixTable),
        prixM2: versMontant(v.prixM2),
        remisePrecommandePct: 0,
        dateLimiteRemise: null,
      })
      .subscribe({
        next: (zone) => {
          this.zones.update((zones) => [...zones, zone]);
          this.formulaire.reset();
          this.envoi.set(false);
        },
        error: (reponse: HttpErrorResponse) => {
          this.envoi.set(false);
          this.erreur.set(this.messagePour(reponse));
        },
      });
  }

  /** La capacité couvre les tables déjà réservées dans la zone. */
  private capaciteSuffisante(ctrl: AbstractControl): ValidationErrors | null {
    // Appelé à la construction du formulaire, avant l'initialisation des signaux.
    const minimum = this.capaciteMinimale?.() ?? 0;
    return ctrl.value !== null && Number(ctrl.value) < minimum
      ? { capaciteInsuffisante: minimum }
      : null;
  }

  /** Ouvre le formulaire de modification, prérempli avec la zone. */
  modifier(zone: ZoneTarifaire): void {
    this.erreur.set(null);
    this.enEdition.set(zone);
    this.edition.reset({
      nom: zone.nom,
      capacite: zone.capacite,
      prixTable: zone.prixTable.replace('.', ','),
      prixM2: zone.prixM2.replace('.', ','),
      remisePrecommandePct: zone.remisePrecommandePct,
      dateLimiteRemise: zone.dateLimiteRemise ?? '',
    });
  }

  annulerEdition(): void {
    this.enEdition.set(null);
  }

  protected invalideEdition(nom: keyof typeof this.edition.controls): boolean {
    const ctrl = this.edition.controls[nom];
    return ctrl.invalid && ctrl.touched;
  }

  enregistrer(): void {
    const zone = this.enEdition();
    if (!zone) return;
    if (this.edition.invalid) {
      this.edition.markAllAsTouched();
      return;
    }
    const v = this.edition.getRawValue();
    this.envoi.set(true);
    this.erreur.set(null);
    this.service
      .modifierZone(this.id(), zone.id, {
        nom: v.nom.trim(),
        capacite: Number(v.capacite),
        prixTable: versMontant(v.prixTable),
        prixM2: versMontant(v.prixM2),
        remisePrecommandePct: Number(v.remisePrecommandePct),
        dateLimiteRemise: v.dateLimiteRemise || null,
      })
      .subscribe({
        next: (modifiee) => {
          this.zones.update((zones) => zones.map((z) => (z.id === modifiee.id ? modifiee : z)));
          this.enEdition.set(null);
          this.envoi.set(false);
        },
        error: (reponse: HttpErrorResponse) => {
          this.envoi.set(false);
          this.erreur.set(this.messagePour(reponse));
        },
      });
  }

  supprimer(zone: ZoneTarifaire): void {
    if (!confirm(`Supprimer la zone « ${zone.nom} » ?`)) return;
    this.erreur.set(null);
    this.service.supprimerZone(this.id(), zone.id).subscribe({
      next: () => this.zones.update((zones) => zones.filter((z) => z.id !== zone.id)),
      error: (reponse: HttpErrorResponse) => this.erreur.set(this.messagePour(reponse)),
    });
  }

  /** Affichage d'un montant de l'API ("26.67") à la française. */
  protected euros(montant: string): string {
    return `${montant.replace('.', ',')} €`;
  }

  private messagePour(reponse: HttpErrorResponse): string {
    const corps = reponse.error as ErreurApi | null;
    switch (corps?.code) {
      case 'ZONE_RESERVEE':
        return 'Des réservations ont des tables dans cette zone : elle ne peut pas être supprimée.';
      case 'DERNIERE_ZONE':
        return 'Un festival garde au moins une zone tarifaire.';
      case 'ZONE_UTILISEE_PAR_LE_PLAN':
        return 'Une zone du plan est rattachée à cette zone : changez-la d’abord.';
      case 'CAPACITE_INSUFFISANTE':
        return corps.message;
      case 'NOM_DEJA_UTILISE':
        return 'Une zone de ce festival porte déjà ce nom.';
    }
    if (reponse.status === 0)
      return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
    if (reponse.status === 403) return 'Seul un administrateur peut modifier les zones.';
    if (reponse.status === 400 && corps?.message) return corps.message;
    return 'L’opération a échoué. Réessayez dans quelques instants.';
  }
}
