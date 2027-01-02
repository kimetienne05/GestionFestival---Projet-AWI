import { Component, computed, input, linkedSignal } from '@angular/core';

/** Initiales affichées sans logo : première lettre des deux premiers mots du nom. */
export function initiales(nom: string): string {
  return nom
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((mot) => mot[0]!.toLocaleUpperCase('fr'))
    .join('');
}

/**
 * Logo d'une structure, ou ses initiales s'il n'y en a pas ou si l'image ne se charge pas.
 * Décoratif : le nom de la structure est toujours écrit à côté.
 */
@Component({
  selector: 'app-logo-structure',
  templateUrl: './logo-structure.html',
})
export class LogoStructure {
  readonly nom = input.required<string>();
  readonly url = input<string | null>(null);

  protected readonly initiales = computed(() => initiales(this.nom()));
  /** Image introuvable ; remis à zéro quand l'adresse change. */
  protected readonly echec = linkedSignal({ source: this.url, computation: () => false });
}
