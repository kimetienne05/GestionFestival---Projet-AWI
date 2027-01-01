import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Profil } from '../../models/api.types';
import { SessionService } from '../../services/session.service';
import { FestivalCourantService } from '../../../features/festivals/festival-courant.service';
import { Bandeau } from './bandeau';

@Component({ template: '' })
class PageVide {}

async function afficher(profil: Profil | null, adresse = '/') {
  TestBed.configureTestingModule({
    imports: [Bandeau],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: '**', component: PageVide }]),
    ],
  });
  await TestBed.inject(Router).navigateByUrl(adresse);
  const http = TestBed.inject(HttpTestingController);
  // La session est retrouvée comme au démarrage de l'application (GET /auth/moi).
  TestBed.inject(SessionService).restaurer().subscribe();
  const moi = http.expectOne('/api/v1/auth/moi');
  if (profil) moi.flush(profil);
  else moi.flush({ code: 'NON_AUTHENTIFIE' }, { status: 401, statusText: '' });

  const fixture = TestBed.createComponent(Bandeau);
  await fixture.whenStable();
  if (profil) {
    http.expectOne('/api/v1/festivals').flush({
      elements: [
        {
          id: 3,
          nom: 'Festival du Jeu 2027',
          lieu: 'M',
          dateDebut: '2027-03-12',
          dateFin: '2027-03-14',
          creeLe: '2026-11-02T10:00:00Z',
          estArchive: false,
          zones: [],
        },
        {
          id: 2,
          nom: 'Festival du Jeu 2026',
          lieu: 'M',
          dateDebut: '2026-03-13',
          dateFin: '2026-03-15',
          creeLe: '2025-11-02T10:00:00Z',
          estArchive: false,
          zones: [],
        },
      ],
      total: 2,
    });
    await fixture.whenStable();
  }
  return fixture.nativeElement as HTMLElement;
}

/** Festivals proposés dans la bulle. */
const choix = (element: HTMLElement) => [
  ...element.querySelectorAll<HTMLButtonElement>('#menu-festival button'),
];

/** Nom affiché dans le bandeau, et rang du festival coché dans la bulle. */
const affiche = (element: HTMLElement) => [
  element.querySelector('[data-test="festival-courant"] .font-bold')?.textContent,
  choix(element).findIndex((b) => b.getAttribute('aria-current') === 'true'),
];

describe('Bandeau', () => {
  const fermer = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    fermer.mockClear();
    HTMLElement.prototype.hidePopover = fermer; // absent de l'environnement de test
  });

  it('propose la connexion au visiteur, sans rubriques', async () => {
    const element = await afficher(null);
    expect(element.textContent).toContain('Connexion');
    expect(element.querySelector('nav')).toBeNull();
  });

  it('montre à l’administrateur toutes les rubriques, le festival courant et son compte', async () => {
    const element = await afficher({ id: 1, login: 'admin', niveau: 5, tresorier: false });
    expect(element.querySelectorAll('nav a').length).toBe(8);
    expect(element.textContent).toContain('Festival du Jeu 2027');
    expect(element.querySelector('#menu-compte')?.textContent).toContain('Administrateur');
  });

  it('change le festival courant depuis le sélecteur', async () => {
    const element = await afficher({ id: 1, login: 'membre', niveau: 1, tresorier: false });
    const courant = TestBed.inject(FestivalCourantService);
    expect(choix(element).map((b) => b.querySelector('span span')?.textContent)).toEqual([
      'Festival du Jeu 2027',
      'Festival du Jeu 2026',
    ]);
    expect(affiche(element)).toEqual(['Festival du Jeu 2027', 0]); // par défaut, le dernier créé

    choix(element)[1]!.click();
    expect(courant.festivalCourant()?.id).toBe(2);
    expect(fermer).toHaveBeenCalled();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(affiche(element)).toEqual(['Festival du Jeu 2026', 1]);

    // Un choix fait ailleurs (carte d'un festival) se voit aussi dans le bandeau.
    courant.choisir(3);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(affiche(element)).toEqual(['Festival du Jeu 2027', 0]);
  });

  it('ouvre la même page pour le festival choisi, quand on est sur la page d’un festival', async () => {
    const element = await afficher(
      { id: 1, login: 'admin', niveau: 5, tresorier: false },
      '/festivals/3/zones',
    );
    choix(element)[1]!.click();
    await TestBed.inject(ApplicationRef).whenStable();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/festivals/2/zones'));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(TestBed.inject(FestivalCourantService).festivalCourant()?.id).toBe(2);
    expect(affiche(element)).toEqual(['Festival du Jeu 2026', 1]);
  });

  it('suit la page ouverte par un lien, mais ignore un festival inconnu', async () => {
    await afficher({ id: 1, login: 'membre', niveau: 1, tresorier: false }, '/festivals/2/zones');
    const courant = TestBed.inject(FestivalCourantService);
    expect(courant.festivalCourant()?.id).toBe(2); // et non 3, le dernier créé

    await TestBed.inject(Router).navigateByUrl('/festivals/999/zones');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(courant.festivalCourant()?.id).toBe(2);
  });
});
