import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Profil } from '../../models/api.types';
import { SessionService } from '../../services/session.service';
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
      ],
      total: 1,
    });
    await fixture.whenStable();
  }
  return fixture.nativeElement as HTMLElement;
}

describe('Bandeau', () => {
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
});
