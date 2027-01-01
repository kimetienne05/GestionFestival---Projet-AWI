import { Component, computed, input, signal } from '@angular/core';

/**
 * Bouton « œil » d'un champ mot de passe : affiche ou masque la saisie.
 * À placer après le champ, dans un parent `relative` ; le champ lit son type ici :
 * `<input [type]="oeil.type()" /><app-oeil-mot-de-passe #oeil champ="id-du-champ" />`
 */
@Component({
  selector: 'app-oeil-mot-de-passe',
  templateUrl: './oeil-mot-de-passe.html',
})
export class OeilMotDePasse {
  /** Identifiant du champ commandé. */
  readonly champ = input.required<string>();
  /** Nom du champ, lu par les lecteurs d'écran : distingue les boutons d'un même formulaire. */
  readonly nom = input('le mot de passe');

  protected readonly estVisible = signal(false);
  readonly type = computed(() => (this.estVisible() ? 'text' : 'password'));
  protected readonly libelle = computed(
    () => `${this.estVisible() ? 'Masquer' : 'Afficher'} ${this.nom()}`,
  );

  protected basculer(): void {
    this.estVisible.update((visible) => !visible);
  }
}
