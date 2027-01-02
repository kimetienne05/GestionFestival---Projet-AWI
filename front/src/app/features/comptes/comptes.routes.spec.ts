import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { Profil } from '../../core/models/api.types';
import { SessionService } from '../../core/services/session.service';

/** Adresse obtenue en ouvrant /comptes avec ce profil ; null : visiteur. */
async function ouvrirComptes(profil: Profil | null): Promise<string> {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes)],
  });
  const reponse = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  const moi = reponse.expectOne('/api/v1/auth/moi');
  if (profil) moi.flush(profil);
  else moi.flush(null, { status: 401, statusText: 'Unauthorized' });
  await RouterTestingHarness.create('/comptes');
  return TestBed.inject(Router).url;
}

describe('Accès à la rubrique Comptes (annexe C)', () => {
  it('s’ouvre pour l’administrateur', async () => {
    expect(await ouvrirComptes({ id: 1, login: 'a', niveau: 5, tresorier: false })).toBe(
      '/comptes',
    );
  });

  it('renvoie à l’accueil un commercial, même trésorier', async () => {
    expect(await ouvrirComptes({ id: 2, login: 'c', niveau: 4, tresorier: true })).toBe(
      '/festivals',
    );
  });

  it('renvoie le visiteur à la connexion', async () => {
    expect(await ouvrirComptes(null)).toBe('/connexion?retour=%2Fcomptes');
  });
});
