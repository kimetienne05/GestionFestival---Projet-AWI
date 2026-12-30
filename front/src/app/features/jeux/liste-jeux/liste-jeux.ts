import { Component, effect, inject, input } from '@angular/core';
import { Jeu } from '../../../core/models/api.types';
import { JeuService } from '../jeu.service';

/** Jeux d'un éditeur (BF6, UC5). */
@Component({
  selector: 'app-liste-jeux',
  templateUrl: './liste-jeux.html',
})
export class ListeJeux {
  private readonly service = inject(JeuService);

  readonly editeurId = input.required<number>();

  protected readonly jeux = this.service.jeux;
  protected readonly chargement = this.service.chargement;
  protected readonly erreur = this.service.erreur;

  constructor() {
    effect(() => this.service.charger(this.editeurId()));
  }

  /** « 8 », « 2 à 4 », « 3 et plus », « jusqu’à 6 » ou « — ». */
  protected joueurs({ nbJoueursMin: min, nbJoueursMax: max }: Jeu): string {
    if (min === null) return max === null ? '—' : `jusqu’à ${max}`;
    if (max === null) return `${min} et plus`;
    return min === max ? `${min}` : `${min} à ${max}`;
  }
}