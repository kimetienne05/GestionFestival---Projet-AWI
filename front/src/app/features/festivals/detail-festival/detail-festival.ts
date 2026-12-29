import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Festival } from '../../../core/models/api.types';
import { ContactMail } from '../../../shared/contact-mail/contact-mail';
import { Periode, periodeDe } from '../../../shared/periode/periode';
import { FestivalService } from '../festival.service';

const LIBELLES_PERIODE: Record<Periode, string> = {
  'a-venir': 'À venir',
  'en-cours': 'En ce moment',
  termine: 'Terminé',
};

/**
 * Page publique d'un festival (#65, BF12, Q26) : dates, lieu et tables restantes par zone.
 * Aucun prix ni remise : l'API ne les envoie pas au visiteur, et la page ne les affiche jamais,
 * même à un compte connecté. Un festival archivé est introuvable pour le visiteur.
 */
@Component({
  imports: [ContactMail, DatePipe, RouterLink],
  templateUrl: './detail-festival.html',
})
export class DetailFestival {
  private readonly service = inject(FestivalService);

  /** :id de l'URL (withComponentInputBinding). */
  readonly id = input.required<string>();

  protected readonly festival = signal<Festival | null>(null);
  protected readonly introuvable = signal(false);
  protected readonly erreur = signal(false);
  private readonly essai = signal(0);

  private readonly periode = computed<Periode | null>(() => {
    const festival = this.festival();
    return festival ? periodeDe(festival) : null;
  });
  protected readonly libellePeriode = computed(() => {
    const periode = this.periode();
    return periode ? LIBELLES_PERIODE[periode] : '';
  });
  protected readonly termine = computed(() => this.periode() === 'termine');
  protected readonly tablesRestantes = computed(
    () => this.festival()?.zones.reduce((s, z) => s + z.tablesRestantes, 0) ?? 0,
  );

  constructor() {
    // Recharge quand l'adresse change ou sur « Réessayer » ; la requête précédente est annulée.
    effect((nettoyer) => {
      this.essai();
      const id = Number(this.id());
      this.festival.set(null);
      this.erreur.set(false);
      // Variable locale : lire le signal ici relancerait le chargement à chaque 404.
      const idInvalide = !Number.isInteger(id) || id < 1;
      this.introuvable.set(idInvalide);
      if (idInvalide) return;
      const requete = this.service.detail(id).subscribe({
        next: (festival) => this.festival.set(festival),
        error: (e: HttpErrorResponse) =>
          e.status === 404 ? this.introuvable.set(true) : this.erreur.set(true),
      });
      nettoyer(() => requete.unsubscribe());
    });
  }

  protected reessayer(): void {
    this.essai.update((n) => n + 1);
  }

  /** Part déjà réservée d'une zone, en pourcentage. */
  protected occupation(capacite: number, restantes: number): number {
    return capacite === 0 ? 0 : Math.round(((capacite - restantes) / capacite) * 100);
  }
}
