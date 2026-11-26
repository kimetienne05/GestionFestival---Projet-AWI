import { Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Festival } from '../../core/models/api.types';

/** Carte d'un festival (BF12) : nom, lieu, dates, tables disponibles au total et par zone. */
@Component({
  selector: 'app-carte-festival',
  imports: [DatePipe],
  templateUrl: './carte-festival.html',
})
export class CarteFestival {
  readonly festival = input.required<Festival>();
  /** Vrai si c'est le festival sur lequel l'utilisateur travaille. */
  readonly courant = input(false);
  /** Vrai si l'utilisateur peut choisir ce festival (compte connecté). */
  readonly choisissable = input(false);
  readonly choisir = output<number>();
  /** Rang de la carte : choisit la couleur de sa tuile (tomate, moutarde, menthe, lagon). */
  readonly couleur = input(0);

  protected readonly tuile = computed(
    () => ['bg-tomate-500', 'bg-moutarde-400', 'bg-menthe-500', 'bg-lagon-500'][this.couleur() % 4],
  );

  protected readonly capaciteTotale = computed(() =>
    this.festival().zones.reduce((s, z) => s + z.capacite, 0),
  );
  protected readonly tablesRestantes = computed(() =>
    this.festival().zones.reduce((s, z) => s + z.tablesRestantes, 0),
  );
  protected readonly complet = computed(
    () => this.capaciteTotale() > 0 && this.tablesRestantes() === 0,
  );
  protected readonly unSeulJour = computed(
    () => this.festival().dateDebut === this.festival().dateFin,
  );

  /** Part occupée, en pourcentage, pour la barre de remplissage. */
  protected occupation(capacite: number, restantes: number): number {
    return capacite === 0 ? 0 : Math.round(((capacite - restantes) / capacite) * 100);
  }
}
