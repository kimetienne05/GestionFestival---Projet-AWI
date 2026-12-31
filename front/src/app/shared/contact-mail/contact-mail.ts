import { Component, computed, input, signal } from '@angular/core';
import { MAIL_ASSOCIATION, lienMail } from '../../core/contact';

/**
 * Bloc « écrire à l'association » des pages du visiteur (#65) : d'après le client, tout se fait
 * par mail. Les messages sont préremplis pour que l'association reçoive les bonnes informations.
 */
@Component({
  selector: 'app-contact-mail',
  templateUrl: './contact-mail.html',
})
export class ContactMail {
  /** Festival concerné, repris dans l'objet du mail ; null sur l'accueil. */
  readonly festival = input<string | null>(null);
  /** Faux quand il n'y a plus de table à réserver : seule la question reste proposée. */
  readonly reservable = input(true);

  protected readonly adresse = MAIL_ASSOCIATION;
  protected readonly copie = signal<'' | 'faite' | 'impossible'>('');

  protected readonly lienReservation = computed(() => {
    const festival = this.festival();
    return lienMail(`Réservation de tables${festival ? ` : ${festival}` : ''}`, [
      'Bonjour,',
      '',
      'Nous souhaitons réserver des tables.',
      '',
      `Festival : ${festival ?? ''}`,
      'Nom de la structure : ',
      'Éditeur ou prestataire : ',
      'Nombre de tables : ',
      'Espace souhaité : ',
      'Jeux présentés : ',
      'Nom et téléphone du contact : ',
    ]);
  });

  protected readonly lienQuestion = computed(() => {
    const festival = this.festival();
    return lienMail(festival ? `Question : ${festival}` : 'Question sur les festivals');
  });

  /** Pour ceux qui lisent leurs mails dans le navigateur, sans logiciel qui ouvre les liens mailto. */
  protected async copier(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.adresse);
      this.copie.set('faite');
    } catch {
      this.copie.set('impossible');
    }
  }
}
