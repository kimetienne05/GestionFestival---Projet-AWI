import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Festival } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { FestivalCourantService } from '../festival-courant.service';
import { ListeFestivals } from './liste-festivals';

registerLocaleData(localeFr);

function festival(id: number, nom: string, lieu: string, estArchive = false): Festival {
  return {
    id,
    nom,
    lieu,
    dateDebut: '2027-03-12',
    dateFin: '2027-03-14',
    creeLe: `2026-0${id}-01T10:00:00Z`,
    estArchive,
    zones: [],
  };
}

// Ordre de l'API : du plus récent au plus ancien.
const FESTIVALS = [
  festival(3, 'Festival du Jeu 2027', 'Montpellier, Corum'),
  festival(2, 'Nuit du Jeu d’automne 2026', 'Montpellier, Salle Pagézy'),
  festival(1, 'Festival du Jeu 2026', 'Montpellier, Corum', true),
];

async function creerPage(connecte = true) {
  localStorage.clear();
  TestBed.configureTestingModule({
    imports: [ListeFestivals],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: LOCALE_ID, useValue: 'fr' },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  if (connecte) {
    TestBed.inject(SessionService).restaurer().subscribe();
    http
      .expectOne('/api/v1/auth/moi')
      .flush({ id: 1, login: 'claire', niveau: 4, tresorier: false });
  }
  const fixture = TestBed.createComponent(ListeFestivals);
  http.expectOne('/api/v1/festivals').flush({ elements: FESTIVALS, total: 3 });
  await fixture.whenStable();
  const page = fixture.componentInstance;
  const noms = () => page['festivalsAffiches']().map((f) => f.id);
  return { fixture, page, noms };
}

describe('ListeFestivals', () => {
  it('affiche toujours le festival en cours de gestion en premier', async () => {
    const { noms, fixture } = await creerPage();
    expect(noms()).toEqual([3, 2, 1]); // par défaut, le dernier créé
    TestBed.inject(FestivalCourantService).choisir(1);
    await fixture.whenStable();
    expect(noms()).toEqual([1, 3, 2]);
  });

  it('cache au visiteur les festivals archivés et leur filtre, et mène à la page du festival', async () => {
    const { noms, page, fixture } = await creerPage(false);
    const element = fixture.nativeElement as HTMLElement;
    expect([...noms()].sort()).toEqual([2, 3]);
    expect(element.textContent).not.toContain('Archivé');
    expect(element.querySelector('input[name="filtre-archive"]')).toBeNull();
    expect(element.querySelector('a[href="/festivals/3"]')).not.toBeNull();
    // Filtre resté actif après une déconnexion : sans effet pour le visiteur.
    page['filtreArchive'].set('archives');
    expect([...noms()].sort()).toEqual([2, 3]);
  });

  it('filtre sur le nom ou le lieu, sans tenir compte des accents ni des majuscules', async () => {
    const { page, noms } = await creerPage();
    page['recherche'].set('pagezy');
    expect(noms()).toEqual([2]);
    page['recherche'].set('FESTIVAL DU JEU');
    expect(noms()).toEqual([3, 1]);
  });

  it('filtre sur l’étiquette « Archivé » et efface les filtres', async () => {
    const { page, noms, fixture } = await creerPage();
    page['filtreArchive'].set('archives');
    expect(noms()).toEqual([1]);
    page['filtreArchive'].set('actifs');
    expect(noms()).toEqual([3, 2]);

    page['recherche'].set('introuvable');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Aucun festival ne correspond');
    (
      [...element.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Effacer les filtres'),
      ) as HTMLButtonElement
    ).click();
    expect(noms()).toEqual([3, 2, 1]);
  });
});
