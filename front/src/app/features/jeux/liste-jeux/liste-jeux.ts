import { Component, effect, inject, input, signal, computed } from '@angular/core';
import { Jeu } from '../../../core/models/api.types';
import { JeuService } from '../jeu.service';

/** Jeux d'un éditeur (BF6, UC5). */
type Colonne = 'nom' | 'type' | 'ageMin' | 'ageMax' | 'joueurs';


const COLONNES: { cle: Colonne; libelle: string }[] = [
  { cle: 'nom', libelle: 'Nom' },
  { cle: 'type', libelle: 'Type' },
  { cle: 'ageMin', libelle: 'Âge min.' },
  { cle: 'ageMax', libelle: 'Âge max.' },
  { cle: 'joueurs', libelle: 'Joueurs' },
];

function valeur(jeu: Jeu, colonne: Colonne): string | number | null {
  if (colonne === 'type') return jeu.type?.libelle ?? null;
  if (colonne === 'joueurs') return jeu.nbJoueursMin ?? jeu.nbJoueursMax;
  return jeu[colonne];
}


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
  protected readonly colonnes = COLONNES;
  protected readonly tri = signal<{ colonne: Colonne; sens: 1 | -1 }>({ colonne: 'nom', sens: 1 });

  /** Valeurs non renseignées à la fin dans les deux sens ; à égalité, ordre des noms. */
  protected readonly jeuxTries = computed(() => {
    const { colonne, sens } = this.tri();
    return [...this.jeux()].sort((a, b) => {
      const x = valeur(a, colonne);
      const y = valeur(b, colonne);
      if (x === y) return a.nom.localeCompare(b.nom, 'fr');
      if (x === null) return 1;
      if (y === null) return -1;
      const ecart = typeof x === 'number' ? x - Number(y) : x.localeCompare(String(y), 'fr');
      return sens * ecart || a.nom.localeCompare(b.nom, 'fr');
    });
  });
  constructor() {
    effect(() => this.service.charger(this.editeurId()));
  }
  protected trier(colonne: Colonne): void {
    this.tri.update((t) => ({ colonne, sens: t.colonne === colonne && t.sens === 1 ? -1 : 1 }));
  }
  /** « 8 », « 2 à 4 », « 3 et plus », « jusqu’à 6 » ou « — ». */
  protected joueurs({ nbJoueursMin: min, nbJoueursMax: max }: Jeu): string {
    if (min === null) return max === null ? '—' : `jusqu’à ${max}`;
    if (max === null) return `${min} et plus`;
    return min === max ? `${min}` : `${min} à ${max}`;
  }
}

