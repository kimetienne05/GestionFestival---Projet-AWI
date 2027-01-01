import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { Festival } from '../../core/models/api.types';
import { SessionService } from '../../core/services/session.service';

registerLocaleData(localeFr);

function festival(id: number, annee: number, estArchive = false): Festival {
  return {
    id,
    nom: `Festival ${id}`,
    lieu: 'Montpellier',
    dateDebut: `${annee}-03-12`,
    dateFin: `${annee}-03-14`,
    creeLe: '2026-11-02T10:00:00Z',
    estArchive,
    zones: [],
  };
}

function preparer() {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter(routes, withComponentInputBinding()),
      { provide: LOCALE_ID, useValue: 'fr' },
    ],
  });
  return TestBed.inject(HttpTestingController);
}

describe('Accueil du visiteur', () => {
  it('explique le concept et annonce les prochains festivals, sans les passés ni les archivés', async () => {
    const http = preparer();
    const harnais = await RouterTestingHarness.create('/');
    http.expectOne('/api/v1/festivals').flush({
      elements: [festival(1, 2999), festival(2, 2020), festival(3, 2998, true), festival(4, 2998)],
      total: 4,
    });
    await harnais.fixture.whenStable();
    const element = harnais.routeNativeElement?.parentElement as HTMLElement;
    expect(element.querySelector('h1')?.textContent).toContain('Un festival pour jouer ensemble');
    expect(element.textContent).toContain('Comment ça se passe');
    const noms = [...element.querySelectorAll('app-carte-festival h2')].map((h) =>
      h.textContent?.trim(),
    );
    expect(noms).toEqual(['Festival 4', 'Festival 1']);
    expect(element.querySelector('[data-test="prochain"]')?.textContent).toMatch(
      /Prochain rendez-vous[\s\S]*Festival 4[\s\S]*14 mars 2998/,
    );
    expect(element.querySelector('[data-test="mail-reservation"]')).not.toBeNull();
  });

  it('dit qu’aucune date n’est annoncée quand il n’y a rien à venir', async () => {
    const http = preparer();
    const harnais = await RouterTestingHarness.create('/');
    http.expectOne('/api/v1/festivals').flush({ elements: [festival(2, 2020)], total: 1 });
    await harnais.fixture.whenStable();
    const element = harnais.routeNativeElement?.parentElement as HTMLElement;
    expect(element.textContent).toContain('Aucune date n’est annoncée');
  });

  it('envoie un compte connecté directement à la liste des festivals', async () => {
    const http = preparer();
    TestBed.inject(SessionService).restaurer().subscribe();
    http
      .expectOne('/api/v1/auth/moi')
      .flush({ id: 1, login: 'claire', niveau: 4, tresorier: false });
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/festivals');
  });

  it('ouvre la page d’un festival sans compte', async () => {
    const http = preparer();
    const harnais = await RouterTestingHarness.create('/festivals/1');
    harnais.detectChanges();
    http.expectOne('/api/v1/festivals/1').flush(festival(1, 2999));
    await harnais.fixture.whenStable();
    expect(harnais.routeNativeElement?.textContent).toContain('Festival 1');
  });
});
