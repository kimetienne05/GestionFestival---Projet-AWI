import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Adresse inconnue : renvoie vers la liste des festivals. */
@Component({
  imports: [RouterLink],
  template: `
    <section class="page">
      <h1>Page introuvable</h1>
      <p>Cette page n’existe pas ou a été déplacée.</p>
      <a class="bouton" routerLink="/festivals">Voir les festivals</a>
    </section>
  `,
})
export class PageIntrouvable {}
