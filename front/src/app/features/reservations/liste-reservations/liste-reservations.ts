import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { concatMap, finalize, from, toArray } from 'rxjs';
import {
  AnnulationReservation,
  ErreurApi,
  Facture,
  FacturesReservation,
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
 * Réservations du festival courant (#83) : annulation par le commercial, étiquette « À rembourser »
 * pour le commercial et le trésorier, remboursement noté par le trésorier (#55).
 * Les autres rôles reçoivent de l'API la forme publique, sans statut ni prix (ADR-002) : ces
 * colonnes ne sont pas affichées.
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
  /** Trésorier seul, quel que soit le niveau (ADR-003). */
  protected readonly peutRembourser = computed(() => this.session.profil()?.tresorier === true);

  protected readonly tri = signal<{ colonne: ColonneTri; croissant: boolean }>({
    colonne: 'exposant',
    croissant: true,
  });
  protected readonly page = signal(1);
  /** Réservation dont l'annulation ou le remboursement est en cours : les boutons sont bloqués. */
  protected readonly enCours = signal<number | null>(null);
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

    this.enCours.set(reservation.id);
    this.succes.set(null);
    this.erreur.set(null);
    this.service.annuler(reservation.id).subscribe({
      next: (resultat) => {
        this.enCours.set(null);
        this.succes.set(messageSucces(nom, resultat));
      },
      error: (reponse: HttpErrorResponse) => {
        this.enCours.set(null);
        this.erreur.set(messageErreur(reponse));
        // Annulée entre-temps par quelqu'un d'autre : la liste affichée n'est plus à jour.
        if (reponse.status === 409 || reponse.status === 404) this.service.charger();
      },
    });
  }

  /** Lit les factures à rembourser, demande confirmation, puis les note comme remboursées. */
  protected rembourser(reservation: ReservationComplete): void {
    const { nom } = reservation.exposant;
    this.enCours.set(reservation.id);
    this.succes.set(null);
    this.erreur.set(null);
    this.service.factures(reservation.id).subscribe({
      next: (pieces) => {
        const factures = pieces.elements.filter((f) => f.statut === 'a_rembourser');
        if (factures.length === 0) {
          // Remboursée entre-temps : la liste affichée n'est plus à jour.
          this.enCours.set(null);
          this.erreur.set('Il n’y a plus rien à rembourser pour cette réservation.');
          this.service.charger();
        } else if (confirm(this.questionRemboursement(nom, factures, pieces))) {
          this.noterRemboursements(nom, factures);
        } else {
          this.enCours.set(null);
        }
      },
      error: (reponse: HttpErrorResponse) => {
        this.enCours.set(null);
        this.erreur.set(messageErreurRemboursement(reponse));
      },
    });
  }

  private noterRemboursements(nom: string, factures: Facture[]): void {
    from(factures)
      .pipe(
        concatMap((f) => this.service.rembourser(f.id)),
        toArray(),
        finalize(() => {
          this.enCours.set(null);
          this.service.charger(); // même après une erreur : une partie a pu être notée
        }),
      )
      .subscribe({
        next: () => this.succes.set(`Remboursement de « ${nom} » noté (${numerosDe(factures)}).`),
        error: (reponse: HttpErrorResponse) => this.erreur.set(messageErreurRemboursement(reponse)),
      });
  }

  private questionRemboursement(
    nom: string,
    factures: Facture[],
    { elements, resteAPayer }: FacturesReservation,
  ): string {
    // Avec une autre facture en cours, le solde mélange ce qui est dû et ce qui est à rendre.
    const factureEnCours = elements.some((f) => f.type === 'facture' && f.statut === 'emise');
    const aRendre = -Number(resteAPayer);
    const montant =
      !factureEnCours && aRendre > 0 ? `Montant à rendre : ${EUROS.format(aRendre)}.\n` : '';
    return (
      `Avez-vous remboursé « ${nom} » ?\n\n${montant}Facture : ${numerosDe(factures)}.\n` +
      'L’application note seulement le remboursement : elle ne fait pas de virement.'
    );
  }
}

function numerosDe(factures: Facture[]): string {
  return factures.map((f) => f.numero).join(', ');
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

function messageErreurRemboursement(reponse: HttpErrorResponse): string {
  if (reponse.status === 0)
    return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
  if (reponse.status === 403) return 'Seul le trésorier peut noter un remboursement.';
  const corps = reponse.error as ErreurApi | null;
  if (reponse.status === 409 && corps?.message) return corps.message;
  return 'Le remboursement n’a pas pu être noté. Réessayez dans quelques instants.';
}
