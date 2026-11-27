import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Festival } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { CarteFestival } from '../../../shared/carte-festival/carte-festival';
import { FestivalCourantService } from '../festival-courant.service';
import { FestivalService } from '../festival.service';

/** Filtre sur l'étiquette « Archivé ». */
export type FiltreArchive = 'tous' | 'actifs' | 'archives';

export const FILTRES_ARCHIVE: { valeur: FiltreArchive; libelle: string }[] = [
  { valeur: 'tous', libelle: 'Tous' },
  { valeur: 'actifs', libelle: 'Non archivés' },
  { valeur: 'archives', libelle: 'Archivés' },
];

/** Texte comparable : minuscules, sans accents (« Pagézy » se trouve en tapant « pagezy »). */
function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('fr')
    .trim();
}

/**
 * Liste interne des festivals (BF12, UC2) : une carte par festival ; un clic sur une carte
 * en fait le festival courant (#64). Le festival courant est toujours affiché en premier.
 * Filtres : recherche sur le nom et le lieu, étiquette « Archivé ».
 * Les pages du visiteur sont traitées à part (#65).
 */
@Component({
  imports: [CarteFestival, RouterLink],
  templateUrl: './liste-festivals.html',
})
export class ListeFestivals {
  protected readonly service = inject(FestivalService);
  protected readonly courant = inject(FestivalCourantService);
  protected readonly session = inject(SessionService);

  protected readonly filtresArchive = FILTRES_ARCHIVE;
  protected readonly recherche = signal('');
  protected readonly filtreArchive = signal<FiltreArchive>('tous');

  /** Identifiant du festival courant, seulement pour un compte connecté. */
  private readonly idCourant = computed(() =>
    this.session.estConnecte() ? (this.courant.festivalCourant()?.id ?? null) : null,
  );

  /** Festivals filtrés ; le festival courant en tête, les autres dans l'ordre de l'API (plus récent d'abord). */
  protected readonly festivalsAffiches = computed<Festival[]>(() => {
    const texte = normaliser(this.recherche());
    const filtre = this.filtreArchive();
    const idCourant = this.idCourant();
    const retenus = this.service
      .festivals()
      .filter(
        (f) =>
          (filtre === 'tous' || (filtre === 'archives') === f.estArchive) &&
          (texte === '' || normaliser(`${f.nom} ${f.lieu}`).includes(texte)),
      );
    const enTete = retenus.filter((f) => f.id === idCourant);
    return [...enTete, ...retenus.filter((f) => f.id !== idCourant)];
  });

  protected readonly filtreActif = computed(
    () => this.recherche().trim() !== '' || this.filtreArchive() !== 'tous',
  );

  constructor() {
    this.service.charger();
  }

  protected rechercher(evenement: Event): void {
    this.recherche.set((evenement.target as HTMLInputElement).value);
  }

  protected reinitialiser(): void {
    this.recherche.set('');
    this.filtreArchive.set('tous');
  }
}
