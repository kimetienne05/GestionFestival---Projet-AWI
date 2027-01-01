import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, numberAttribute, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ErreurApi, ZonePlan, ZoneTarifaire } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { FestivalService } from '../festival.service';

/**
 * Zones du plan d'un festival (#82, BF3) : les emplacements où l'on place les jeux, chacun rattaché
 * à une zone tarifaire. Lecture : compte connecté ; écriture : administrateur. L'API vérifie les
 * droits et refuse (409) la suppression d'une zone où des jeux sont placés.
 */
@Component({
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './zones-plan.html',
})
export class ZonesPlanPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly service = inject(FestivalService);
  protected readonly session = inject(SessionService);

  /** :id de l'URL (withComponentInputBinding). */
  readonly id = input.required({ transform: numberAttribute });

  protected readonly zones = signal<ZonePlan[]>([]);
  protected readonly zonesTarifaires = signal<ZoneTarifaire[]>([]);
  protected readonly chargement = signal(true);
  protected readonly charge = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly envoi = signal(false);

  /** Zone en cours de modification ; null : le formulaire ajoute une zone. */
  protected readonly enEdition = signal<ZonePlan | null>(null);

  protected readonly admin = computed(() => this.session.niveau() >= 5);
  protected readonly festival = computed(() =>
    this.service.festivals().find((f) => f.id === this.id()),
  );

  protected readonly formulaire = this.fb.group({
    nom: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(80)]],
    nbTables: this.fb.control<number | null>(null, [
      Validators.required,
      Validators.min(1),
      Validators.pattern(/^\d+$/),
    ]),
    zoneTarifaireId: this.fb.control<number | null>(null, Validators.required),
  });

  constructor() {
    if (this.service.festivals().length === 0) this.service.charger(); // pour le nom du festival
    effect((nettoyer) => {
      const id = this.id();
      this.chargement.set(true);
      this.charge.set(false);
      this.erreur.set(null);
      this.quitterEdition();
      const requete = forkJoin({
        tarifaires: this.service.zones(id),
        plan: this.service.zonesPlan(id),
      }).subscribe({
        next: ({ tarifaires, plan }) => {
          this.zonesTarifaires.set(tarifaires);
          this.zones.set(plan);
          this.charge.set(true);
          this.chargement.set(false);
        },
        error: () => {
          this.chargement.set(false);
          this.erreur.set(
            'Les zones du plan n’ont pas pu être chargées. Réessayez dans quelques instants.',
          );
        },
      });
      nettoyer(() => requete.unsubscribe());
    });
  }

  protected nomZoneTarifaire(id: number): string {
    return this.zonesTarifaires().find((z) => z.id === id)?.nom ?? '';
  }

  protected invalide(nom: keyof typeof this.formulaire.controls): boolean {
    const ctrl = this.formulaire.controls[nom];
    return ctrl.invalid && ctrl.touched;
  }

  /** Reprend la zone dans le formulaire. */
  modifier(zone: ZonePlan): void {
    this.erreur.set(null);
    this.enEdition.set(zone);
    this.formulaire.reset({
      nom: zone.nom,
      nbTables: zone.nbTables,
      zoneTarifaireId: zone.zoneTarifaireId,
    });
  }

  quitterEdition(): void {
    this.enEdition.set(null);
    this.formulaire.reset();
  }

  enregistrer(): void {
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      return;
    }
    const v = this.formulaire.getRawValue();
    const donnees = {
      nom: v.nom.trim(),
      nbTables: Number(v.nbTables),
      zoneTarifaireId: Number(v.zoneTarifaireId),
    };
    const modifiee = this.enEdition();
    const requete = modifiee
      ? this.service.modifierZonePlan(this.id(), modifiee.id, donnees)
      : this.service.ajouterZonePlan(this.id(), donnees);
    this.envoi.set(true);
    this.erreur.set(null);
    requete.subscribe({
      next: (zone) => {
        this.zones.update((zones) =>
          modifiee ? zones.map((z) => (z.id === zone.id ? zone : z)) : [...zones, zone],
        );
        this.envoi.set(false);
        this.quitterEdition();
      },
      error: (reponse: HttpErrorResponse) => {
        this.envoi.set(false);
        this.erreur.set(this.messagePour(reponse));
      },
    });
  }

  supprimer(zone: ZonePlan): void {
    if (!confirm(`Supprimer la zone du plan « ${zone.nom} » ?`)) return;
    this.erreur.set(null);
    this.service.supprimerZonePlan(this.id(), zone.id).subscribe({
      next: () => {
        this.zones.update((zones) => zones.filter((z) => z.id !== zone.id));
        if (this.enEdition()?.id === zone.id) this.quitterEdition();
      },
      error: (reponse: HttpErrorResponse) =>
        this.erreur.set(
          // Seul refus prévu par l'annexe G à la suppression.
          reponse.status === 409
            ? `Des jeux sont placés dans « ${zone.nom} » : déplacez-les avant de la supprimer.`
            : this.messagePour(reponse),
        ),
    });
  }

  private messagePour(reponse: HttpErrorResponse): string {
    const corps = reponse.error as ErreurApi | null;
    if (corps?.code === 'NOM_DEJA_UTILISE')
      return 'Une zone du plan de ce festival porte déjà ce nom.';
    if (reponse.status === 0)
      return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
    if (reponse.status === 403) return 'Seul un administrateur peut modifier les zones du plan.';
    if ((reponse.status === 400 || reponse.status === 409) && corps?.message) return corps.message;
    return 'L’opération a échoué. Réessayez dans quelques instants.';
  }
}
