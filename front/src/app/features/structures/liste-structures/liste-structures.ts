import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Structure } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { StructureService } from '../structure.service';

/** Rôle d'une structure, tel que filtré dans la liste (ADR-011 : rôles cumulables). */
export type Role = 'editeur' | 'distributeur' | 'exposant';

export const ROLES: { valeur: Role; libelle: string }[] = [
  { valeur: 'editeur', libelle: 'Éditeur' },
  { valeur: 'distributeur', libelle: 'Distributeur' },
  { valeur: 'exposant', libelle: 'Exposant' },
];

/** La structure a-t-elle ce rôle ? */
export function aLeRole(structure: Structure, role: Role): boolean {
  switch (role) {
    case 'editeur':
      return structure.estEditeur;
    case 'distributeur':
      return structure.estDistributeur;
    case 'exposant':
      return structure.estExposant;
  }
}

/** Colonnes triables. */
export type ColonneTri = 'nom' | 'ville';

/** Texte comparable : minuscules, sans accents. */
function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('fr')
    .trim();
}

/**
 * Liste des structures (BF4, UC3) : tri par nom ou par ville, recherche, filtre par rôle.
 * Lecture pour tout compte ; le bouton « Nouvelle structure » n'apparaît qu'au commercial.
 */
@Component({
  imports: [RouterLink],
  templateUrl: './liste-structures.html',
})
export class ListeStructures {
  protected readonly service = inject(StructureService);
  protected readonly session = inject(SessionService);

  protected readonly roles = ROLES;
  protected readonly recherche = signal('');
  /** Rôles cochés ; aucun rôle coché : toutes les structures. */
  protected readonly rolesChoisis = signal<ReadonlySet<Role>>(new Set());
  protected readonly tri = signal<{ colonne: ColonneTri; croissant: boolean }>({
    colonne: 'nom',
    croissant: true,
  });

  protected readonly peutCreer = computed(() => this.session.niveau() >= 4);

  protected readonly structuresAffichees = computed<Structure[]>(() => {
    const texte = normaliser(this.recherche());
    const roles = [...this.rolesChoisis()];
    const { colonne, croissant } = this.tri();
    const retenues = this.service
      .structures()
      .filter(
        (s) =>
          (roles.length === 0 || roles.some((r) => aLeRole(s, r))) &&
          (texte === '' ||
            normaliser(`${s.nom} ${s.ville ?? ''} ${s.pays ?? ''} ${s.email ?? ''}`).includes(
              texte,
            )),
      );
    const sens = croissant ? 1 : -1;
    // Les structures sans ville vont à la fin, quel que soit le sens du tri.
    return retenues.sort((a, b) => {
      const va = a[colonne] ?? '';
      const vb = b[colonne] ?? '';
      if (va === '' || vb === '') return va === vb ? 0 : va === '' ? 1 : -1;
      return sens * va.localeCompare(vb, 'fr', { sensitivity: 'base' });
    });
  });

  protected readonly filtreActif = computed(
    () => this.recherche().trim() !== '' || this.rolesChoisis().size > 0,
  );

  constructor() {
    this.service.charger();
  }

  protected rechercher(evenement: Event): void {
    this.recherche.set((evenement.target as HTMLInputElement).value);
  }

  protected basculerRole(role: Role): void {
    const roles = new Set(this.rolesChoisis());
    if (roles.has(role)) roles.delete(role);
    else roles.add(role);
    this.rolesChoisis.set(roles);
  }

  protected trierPar(colonne: ColonneTri): void {
    const actuel = this.tri();
    this.tri.set({
      colonne,
      croissant: actuel.colonne === colonne ? !actuel.croissant : true,
    });
  }

  /** Valeur de aria-sort pour l'en-tête de colonne. */
  protected sensTri(colonne: ColonneTri): 'ascending' | 'descending' | 'none' {
    const { colonne: c, croissant } = this.tri();
    if (c !== colonne) return 'none';
    return croissant ? 'ascending' : 'descending';
  }

  protected reinitialiser(): void {
    this.recherche.set('');
    this.rolesChoisis.set(new Set());
  }

  protected rolesDe(structure: Structure): string[] {
    const libelles = ROLES.filter((r) => aLeRole(structure, r.valeur)).map((r) => r.libelle);
    if (structure.estAssociation) libelles.push('Association');
    return libelles;
  }
}
