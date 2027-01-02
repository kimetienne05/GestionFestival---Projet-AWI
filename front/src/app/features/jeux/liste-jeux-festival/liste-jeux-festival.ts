import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FestivalCourantService } from '../../festivals/festival-courant.service';
import { ColonneTri, JeuxFestivalService, TAILLE_PAGE } from '../jeux-festival.service';

const COLONNES: { valeur: ColonneTri; libelle: string }[] = [
  { valeur: 'nom', libelle: 'Nom' },
  { valeur: 'auteur', libelle: 'Auteurs' },
  { valeur: 'editeur', libelle: 'Éditeur' },
  { valeur: 'zone', libelle: 'Zone du plan' },
];

/**
 * Jeux du festival courant avec leur zone du plan (BF20).
 * L'API trie et pagine (DAT, section 4.3) ; la page envoie seulement les critères.
 */
@Component({
  templateUrl: './liste-jeux-festival.html',
})
export class ListeJeuxFestival {
  protected readonly service = inject(JeuxFestivalService);
  protected readonly festival = inject(FestivalCourantService).festivalCourant;

  protected readonly colonnes = COLONNES;
  protected readonly tri = signal<{ colonne: ColonneTri; croissant: boolean }>({
    colonne: 'nom',
    croissant: true,
  });
  protected readonly page = signal(1);

  protected readonly nombrePages = computed(() =>
    Math.max(1, Math.ceil(this.service.total() / TAILLE_PAGE)),
  );

  private readonly festivalId = computed(() => this.festival()?.id ?? null);

  constructor() {
    // Autre festival : retour à la première page.
    effect(() => {
      this.festivalId();
      untracked(() => this.page.set(1));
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
}