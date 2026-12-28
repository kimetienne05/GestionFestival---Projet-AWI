import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Profil } from '../../models/api.types';
import { SessionService } from '../../services/session.service';
import { FestivalCourantService } from '../../../features/festivals/festival-courant.service';
import { Bandeau } from './bandeau';

async function afficher(profil: Profil | null) {
  TestBed.configureTestingModule({
    imports: [Bandeau],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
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

describe('Bandeau', () => {
  beforeEach(() => localStorage.clear());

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
    const choix = element.querySelector('select')!;
    expect([...choix.options].map((o) => o.text.trim())).toEqual([
      'Festival du Jeu 2027',
      'Festival du Jeu 2026',
    ]);
    expect(choix.value).toBe('3'); // par défaut, le dernier créé

    choix.value = '2';
    choix.dispatchEvent(new Event('change'));
    expect(courant.festivalCourant()?.id).toBe(2);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(choix.value).toBe('2');

    // Un choix fait ailleurs (carte d'un festival) se voit aussi dans le bandeau.
    courant.choisir(3);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(choix.value).toBe('3');
  });
});
