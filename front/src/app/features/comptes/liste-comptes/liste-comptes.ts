import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NOMS_NIVEAUX } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { CompteService, TAILLE_PAGE } from '../compte.service';

/** Liste des comptes (UC9, administrateur) : niveau, indicateur trésorier et état de chacun. */
@Component({
  imports: [RouterLink],
  templateUrl: './liste-comptes.html',
})
export class ListeComptes {
  protected readonly service = inject(CompteService);
  protected readonly session = inject(SessionService);
  protected readonly nomsNiveaux = NOMS_NIVEAUX;

  protected readonly page = signal(1);
  protected readonly nombrePages = computed(() =>
    Math.max(1, Math.ceil(this.service.total() / TAILLE_PAGE)),
  );

  constructor() {
    effect(() => this.service.charger(this.page()));
  }

  protected allerA(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.nombrePages()));
  }
}
