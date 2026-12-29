import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { lienMail } from '../../core/contact';
import { CarteFestival } from '../../shared/carte-festival/carte-festival';
import { ContactMail } from '../../shared/contact-mail/contact-mail';
import { periodeDe, pourVisiteur } from '../../shared/periode/periode';
import { FestivalService } from '../festivals/festival.service';

/** Nombre de festivals annoncés sur l'accueil ; la liste complète est sur /festivals. */
const NB_PROCHAINS = 3;

/**
 * Accueil du visiteur (#65) : ce qu'est un festival de jeux, qui l'anime, et les prochaines dates.
 * Le texte reprend le document de besoin (sections 2 et 3). Le client n'a précisé ni tarifs ni
 * horaires ; il a dit que tout se fait par mail, d'où le bloc de contact.
 */
@Component({
  imports: [CarteFestival, ContactMail, DatePipe, RouterLink],
  templateUrl: './accueil.html',
})
export class Accueil {
  protected readonly service = inject(FestivalService);

  protected readonly prochains = computed(() =>
    pourVisiteur(this.service.festivals())
      .filter((f) => periodeDe(f) !== 'termine')
      .slice(0, NB_PROCHAINS),
  );

  protected readonly enCours = computed(() => {
    const prochain = this.prochains()[0];
    return prochain !== undefined && periodeDe(prochain) === 'en-cours';
  });

  protected readonly lienQuestion = lienMail('Question sur les festivals');

  protected readonly etapes = [
    {
      titre: 'Vous entrez, les tables sont prêtes',
      texte: 'Des tables et des espaces de jeu sont répartis dans tout le festival.',
      couleur: 'bg-tomate-500',
    },
    {
      titre: 'Quelqu’un vous accueille',
      texte: 'Des bénévoles, ou les éditeurs eux-mêmes, animent les espaces de jeu.',
      couleur: 'bg-moutarde-400',
    },
    {
      titre: 'Vous découvrez et vous jouez',
      texte: 'Vous essayez les jeux de société sur place, puis vous passez à la table suivante.',
      couleur: 'bg-menthe-500',
    },
  ];

  protected readonly acteurs = [
    {
      nom: 'L’association',
      role: 'Elle organise le festival et prépare les espaces de jeu, dont les siens.',
    },
    { nom: 'Les bénévoles', role: 'Ils animent des tables et font découvrir les jeux.' },
    { nom: 'Les éditeurs', role: 'Ils viennent présenter les jeux qu’ils publient.' },
    {
      nom: 'Les prestataires',
      role: 'Ils animent un espace avec les jeux d’un ou de plusieurs éditeurs.',
    },
  ];

  constructor() {
    this.service.charger();
  }
}
