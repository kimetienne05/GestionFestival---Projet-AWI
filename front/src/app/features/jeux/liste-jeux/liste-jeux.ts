import { Component, effect, inject, input, signal, computed } from '@angular/core';
import { Jeu, ErreurApi, TypeJeu} from '../../../core/models/api.types';
import { JeuService } from '../jeu.service';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { SessionService } from '../../../core/services/session.service';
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
  imports: [ReactiveFormsModule],
  templateUrl: './liste-jeux.html',
})
export class ListeJeux {
  private readonly service = inject(JeuService);
  private readonly session = inject(SessionService);
  private readonly fb = inject(FormBuilder);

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
  protected readonly peutModifier = computed(() => this.session.niveau() >= 2);
  protected readonly types = signal<TypeJeu[]>([]);
  protected readonly envoi = signal(false);
  protected readonly erreurAction = signal<string | null>(null);

  private readonly age = [Validators.min(0), Validators.max(120)];
  private readonly nombre = [Validators.min(1), Validators.max(1000)];

  protected readonly formulaire = this.fb.group({
    nom: this.fb.nonNullable.control('', [
      Validators.required,
      Validators.pattern(/\S/),
      Validators.maxLength(160),
    ]),
    typeJeuId: this.fb.control<number | null>(null),
    ageMin: this.fb.control<number | null>(null, this.age),
    ageMax: this.fb.control<number | null>(null, this.age),
    nbJoueursMin: this.fb.control<number | null>(null, this.nombre),
    nbJoueursMax: this.fb.control<number | null>(null, this.nombre),
  });

  constructor() {
    this.service.types().subscribe({
      next: (types) => this.types.set(types),
      error: () => this.erreurAction.set('Les types de jeu n’ont pas pu être chargés.'),
    });
    effect(() => this.service.charger(this.editeurId()));
  }

  protected trier(colonne: Colonne): void {
    this.tri.update((t) => ({ colonne, sens: t.colonne === colonne && t.sens === 1 ? -1 : 1 }));
  }

  protected ajouter(): void {
    const v = this.formulaire.getRawValue();
    const inverse = (min: number | null, max: number | null) =>
      min !== null && max !== null && min > max;
    if (
      this.formulaire.invalid ||
      inverse(v.ageMin, v.ageMax) ||
      inverse(v.nbJoueursMin, v.nbJoueursMax)
    ) {
      this.formulaire.markAllAsTouched();
      this.erreurAction.set(
        'Vérifiez le nom et les nombres : un minimum ne peut pas dépasser son maximum.',
      );
      return;
    }
    this.envoi.set(true);
    this.erreurAction.set(null);
    this.service
      .creer({
        ...v,
        nom: v.nom.trim(),
        auteurs: null,
        distributeurId: null,
        editeurId: this.editeurId(),
      })
      .subscribe({
        next: () => {
          this.envoi.set(false);
          this.formulaire.reset();
        },
        error: (reponse: HttpErrorResponse) => {
          this.envoi.set(false);
          this.erreurAction.set(this.messagePour(reponse));
        },
      });
  }

  /** Suppression après confirmation ; l'API refuse (409) un jeu présenté sur un festival. */
  protected supprimer(jeu: Jeu): void {
    if (!confirm(`Supprimer le jeu « ${jeu.nom} » ?`)) return;
    this.erreurAction.set(null);
    this.service.supprimer(jeu.id).subscribe({
      error: (reponse: HttpErrorResponse) => this.erreurAction.set(this.messagePour(reponse)),
    });
  }
  
  private messagePour(reponse: HttpErrorResponse): string {
    const corps = reponse.error as ErreurApi | null;
    return corps?.message ?? 'L’opération a échoué. Réessayez dans quelques instants.';
  }
  /** « 8 », « 2 à 4 », « 3 et plus », « jusqu’à 6 » ou « — ». */
  protected joueurs({ nbJoueursMin: min, nbJoueursMax: max }: Jeu): string {
    if (min === null) return max === null ? '—' : `jusqu’à ${max}`;
    if (max === null) return `${min} et plus`;
    return min === max ? `${min}` : `${min} à ${max}`;
  }
}

