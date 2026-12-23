import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Rubrique prévue mais pas encore développée : évite une page vide ou une erreur 404. */
@Component({
  imports: [RouterLink],
  template: `
    <section class="mx-auto max-w-6xl px-4 pt-12 pb-20 sm:px-8">
      <h1 class="font-titre text-5xl font-extrabold tracking-tight">{{ titre() }}</h1>
      <div
        class="mt-8 flex max-w-xl flex-col items-start gap-4 rounded-2xl border border-trait bg-white p-6"
      >
        <p>Cette rubrique n’est pas encore disponible : elle arrive dans une prochaine version.</p>
        <a routerLink="/festivals" class="bouton-secondaire">Retour aux festivals</a>
      </div>
    </section>
  `,
})
export class PageEnConstruction {
  /** Fourni par les données de la route (withComponentInputBinding). */
  readonly titre = input('Rubrique');
}
