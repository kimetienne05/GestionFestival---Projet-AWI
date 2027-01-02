import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Structure } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { LogoStructure } from '../../../shared/logo-structure/logo-structure';
import {
  ColonneTri,
  CriteresStructures,
  Role,
  StructureService,
  TAILLE_PAGE,
} from '../structure.service';

export const ROLES: { valeur: Role; libelle: string }[] = [
  { valeur: 'editeur', libelle: 'Éditeur' },
  { valeur: 'distributeur', libelle: 'Distributeur' },
  { valeur: 'exposant', libelle: 'Exposant' },
];

/** Délai avant d'envoyer la recherche à l'API, pour ne pas faire une requête par touche. */
const DELAI_RECHERCHE_MS = 300;

/**
 * Liste des structures (BF4, UC3) : tri par nom ou par ville, recherche, filtre par rôle, pagination.
 * L'API pagine, trie et filtre (DAT, section 4.3) ; la page envoie seulement les critères.
 * Lecture pour tout compte ; le bouton « Nouvelle structure » n'apparaît qu'au commercial.
 */
@Component({
  imports: [LogoStructure, RouterLink],
  templateUrl: './liste-structures.html',
})
export class ListeStructures {
  protected readonly service = inject(StructureService);
  protected readonly session = inject(SessionService);

  protected readonly roles = ROLES;
  /** Texte saisi dans le champ ; envoyé à l'API après DELAI_RECHERCHE_MS. */
  protected readonly saisie = signal('');
  private readonly recherche = signal('');
  /** Rôle choisi ; null : toutes les structures. */
  protected readonly role = signal<Role | null>(null);
  protected readonly tri = signal<{ colonne: ColonneTri; croissant: boolean }>({
    colonne: 'nom',
    croissant: true,
  });
  protected readonly page = signal(1);

  protected readonly peutCreer = computed(() => this.session.niveau() >= 4);

  protected readonly filtreActif = computed(
    () => this.recherche().trim() !== '' || this.role() !== null,
  );

  protected readonly nombrePages = computed(() =>
    Math.max(1, Math.ceil(this.service.total() / TAILLE_PAGE)),
  );

  private readonly criteres = computed<CriteresStructures>(() => ({
    page: this.page(),
    taille: TAILLE_PAGE,
    tri: this.tri().colonne,
    ordre: this.tri().croissant ? 'asc' : 'desc',
    role: this.role(),
    recherche: this.recherche(),
  }));

  private minuterie?: ReturnType<typeof setTimeout>;

  constructor() {
    // Chaque changement de critère redemande la page à l'API.
    effect(() => this.service.charger(this.criteres()));
    inject(DestroyRef).onDestroy(() => clearTimeout(this.minuterie));
  }

  protected rechercher(evenement: Event): void {
    this.saisie.set((evenement.target as HTMLInputElement).value);
    clearTimeout(this.minuterie);
    this.minuterie = setTimeout(() => this.appliquerRecherche(), DELAI_RECHERCHE_MS);
  }

  protected effacerRecherche(): void {
    clearTimeout(this.minuterie);
    this.saisie.set('');
    this.appliquerRecherche();
  }

  private appliquerRecherche(): void {
    this.recherche.set(this.saisie());
    this.page.set(1);
  }

  protected choisirRole(role: Role | null): void {
    this.role.set(role);
    this.page.set(1);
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

  protected reinitialiser(): void {
    clearTimeout(this.minuterie);
    this.saisie.set('');
    this.recherche.set('');
    this.role.set(null);
    this.page.set(1);
  }

  protected rolesDe(structure: Structure): string[] {
    const libelles = ROLES.filter(
      (r) =>
        (r.valeur === 'editeur' && structure.estEditeur) ||
        (r.valeur === 'distributeur' && structure.estDistributeur) ||
        (r.valeur === 'exposant' && structure.estExposant),
    ).map((r) => r.libelle);
    if (structure.estAssociation) libelles.push('Association');
    return libelles;
  }
}
