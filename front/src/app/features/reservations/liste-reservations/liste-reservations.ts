import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import {
  AnnulationReservation,
  ErreurApi,
  ReservationComplete,
  ReservationPublique,
  StatutReservation,
} from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { FestivalCourantService } from '../../festivals/festival-courant.service';
import { ColonneTri, ReservationService, TAILLE_PAGE } from '../reservation.service';

const LIBELLES_STATUT: Record<StatutReservation, string> = {
  pas_contacte: 'Pas contacté',
  contacte: 'Contacté',
  discussion: 'En discussion',
  sera_absent: 'Sera absent',
  considere_absent: 'Considéré absent',
  present: 'Présent',
  annulee: 'Annulée',
};

const EUROS = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

/**
 * Réservations du festival courant (#83) : annulation par le commercial et étiquette « À rembourser »
 * pour le commercial et le trésorier. Les autres rôles reçoivent de l'API la forme publique, sans
 * statut ni prix (ADR-002) : ces colonnes ne sont pas affichées.
 */
@Component({
  templateUrl: './liste-reservations.html',
})
export class ListeReservations {
  protected readonly service = inject(ReservationService);
  private readonly session = inject(SessionService);
  protected readonly festival = inject(FestivalCourantService).festivalCourant;

  /** Annexe C : informations commerciales pour le commercial, l'administrateur et le trésorier. */
  protected readonly voitTout = computed(
    () => this.session.niveau() >= 4 || this.session.profil()?.tresorier === true,
  );
  protected readonly peutAnnuler = computed(() => this.session.niveau() >= 4);

  protected readonly tri = signal<{ colonne: ColonneTri; croissant: boolean }>({
    colonne: 'exposant',
    croissant: true,
  });
  protected readonly page = signal(1);
  /** Réservation en cours d'annulation, pour bloquer son bouton. */
  protected readonly annulation = signal<number | null>(null);
  protected readonly succes = signal<string | null>(null);
  protected readonly erreur = signal<string | null>(null);

  protected readonly nombrePages = computed(() =>
    Math.max(1, Math.ceil(this.service.total() / TAILLE_PAGE)),
  );

  /** Lignes du tableau ; `complete` vaut null si l'API a envoyé la forme publique. */
  protected readonly lignes = computed(() =>
    this.service.reservations().map((r) => ({
      id: r.id,
      exposant: r.exposant.nom,
      zones: r.zones,
      tables: nombreTables(r),
      complete: 'statut' in r ? r : null,
    })),
  );

  private readonly festivalId = computed(() => this.festival()?.id ?? null);

  constructor() {
    // Autre festival : retour à la première page, et les messages ne le concernent plus.
    effect(() => {
      this.festivalId();
      untracked(() => {
        this.page.set(1);
        this.succes.set(null);
        this.erreur.set(null);
      });
    });
    effect(() => {
      const festivalId = this.festivalId();
      const { colonne, croissant } = this.tri();
      const page = this.page();
      if (festivalId === null) return;
      untracked(() =>
        this.service.charger({
          festivalId,
          page,
          tri: colonne,
          ordre: croissant ? 'asc' : 'desc',
        }),
      );
    });
  }

  protected libelleStatut(reservation: ReservationComplete): string {
    return LIBELLES_STATUT[reservation.statut];
  }

  protected euros(montant: string): string {
    return EUROS.format(Number(montant));
  }

  protected trierPar(colonne: ColonneTri): void {
    const actuel = this.tri();
    this.tri.set({
      colonne,
      croissant: actuel.colonne === colonne ? !actuel.croissant : true,
    });
    this.page.set(1);
  }

  /** Valeur de aria-sort pour l'en-tête de colonne. */
  protected sensTri(colonne: ColonneTri): 'ascending' | 'descending' | 'none' {
    const { colonne: c, croissant } = this.tri();
    if (c !== colonne) return 'none';
    return croissant ? 'ascending' : 'descending';
  }

  protected allerA(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.nombrePages()));
  }

  /** Annule la réservation après confirmation. La sécurité et les règles sont vérifiées par l'API. */
  protected annuler(reservation: ReservationComplete): void {
    const { nom } = reservation.exposant;
    const question =
      `Annuler la réservation de « ${nom} » ?\n\n` +
      `Ses tables (${nombreTables(reservation)}) seront libérées. ` +
      'Si une facture est en cours, elle sera annulée par un avoir.';
    if (!confirm(question)) return;

    this.annulation.set(reservation.id);
    this.succes.set(null);
    this.erreur.set(null);
    this.service.annuler(reservation.id).subscribe({
      next: (resultat) => {
        this.annulation.set(null);
        this.succes.set(messageSucces(nom, resultat));
      },
      error: (reponse: HttpErrorResponse) => {
        this.annulation.set(null);
        this.erreur.set(messageErreur(reponse));
        // Annulée entre-temps par quelqu'un d'autre : la liste affichée n'est plus à jour.
        if (reponse.status === 409 || reponse.status === 404) this.service.charger();
      },
    });
  }
}

function nombreTables(reservation: ReservationPublique): number {
  return reservation.zones.reduce((total, z) => total + z.nbTables, 0);
}

function messageSucces(nom: string, { reservation, annulations }: AnnulationReservation): string {
  const pieces = annulations.map(
    ({ facture, avoir }) => ` Facture ${facture.numero} annulée par l’avoir ${avoir.numero}.`,
  );
  const suite = reservation.aRembourser ? ' Le trésorier doit rembourser l’exposant.' : '';
  return `La réservation de « ${nom} » est annulée.${pieces.join('')}${suite}`;
}

function messageErreur(reponse: HttpErrorResponse): string {
  if (reponse.status === 0)
    return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
  if (reponse.status === 403) return 'Seul un commercial peut annuler une réservation.';
  if (reponse.status === 404) return 'Cette réservation n’existe plus.';
  const corps = reponse.error as ErreurApi | null;
  if (reponse.status === 409 && corps?.message) return corps.message;
  return 'L’annulation a échoué. Réessayez dans quelques instants.';
}
