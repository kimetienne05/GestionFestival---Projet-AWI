import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DetailFestival } from './detail-festival';

registerLocaleData(localeFr);

const FESTIVAL = {
  id: 3,
  nom: 'Festival du Jeu 2999',
  lieu: 'Montpellier, Corum',
  dateDebut: '2999-03-12',
  dateFin: '2999-03-14',
  creeLe: '2026-11-02T10:00:00Z',
  estArchive: false,
  zones: [
    { id: 7, nom: 'Grand hall', capacite: 120, tablesRestantes: 64 },
    { id: 8, nom: 'Mezzanine', capacite: 40, tablesRestantes: 0 },
  ],
};

async function ouvrir(id = '3') {
  TestBed.configureTestingModule({
    imports: [DetailFestival],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: LOCALE_ID, useValue: 'fr' },
    ],
  });
  const fixture = TestBed.createComponent(DetailFestival);
  fixture.componentRef.setInput('id', id);
  fixture.detectChanges();
  return {
    fixture,
    element: fixture.nativeElement as HTMLElement,
    http: TestBed.inject(HttpTestingController),
  };
}

describe('DetailFestival', () => {
  it('affiche les dates, le lieu et les tables restantes par zone', async () => {
    const { fixture, element, http } = await ouvrir();
    http.expectOne('/api/v1/festivals/3').flush(FESTIVAL);
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent).toContain('Festival du Jeu 2999');
    expect(element.textContent).toContain('Montpellier, Corum');
    expect(element.textContent).toContain('14 mars 2999');
    expect(element.querySelector('[data-test="periode"]')?.textContent).toContain('À venir');
    const zones = [...element.querySelectorAll('[data-test="zone"]')].map((z) => z.textContent);
    expect(zones[0]).toMatch(/64\s+libres sur 120/);
    expect(zones[1]).toContain('Complet');
    const mail = element.querySelector<HTMLAnchorElement>('[data-test="mail-reservation"]');
    expect(decodeURIComponent(mail?.href ?? '')).toContain('Festival du Jeu 2999');
  });

  it('n’affiche jamais de prix, même si l’API en envoie à un compte connecté', async () => {
    const { fixture, element, http } = await ouvrir();
    http
      .expectOne('/api/v1/festivals/3')
      .flush({ ...FESTIVAL, prixRepas: '13.50', surfaceTotaleM2: 3500, tailleTableM2: 4 });
    await fixture.whenStable();
    expect(element.textContent).not.toMatch(/13[.,]50|3\s?500|€|prix|remise/i);
  });

  it('ne parle plus de tables libres pour un festival terminé', async () => {
    const { fixture, element, http } = await ouvrir();
    http
      .expectOne('/api/v1/festivals/3')
      .flush({ ...FESTIVAL, dateDebut: '2020-03-12', dateFin: '2020-03-14' });
    await fixture.whenStable();
    expect(element.querySelector('[data-test="periode"]')?.textContent).toContain('Terminé');
    expect(element.textContent).not.toMatch(/libres?|Complet/);
    expect(element.querySelector('[data-test="mail-reservation"]')).toBeNull();
    expect(element.querySelector('[data-test="mail-question"]')).not.toBeNull();
  });

  it('explique un festival introuvable (404 ou adresse invalide)', async () => {
    const { fixture, element, http } = await ouvrir();
    http
      .expectOne('/api/v1/festivals/3')
      .flush({ code: 'INTROUVABLE' }, { status: 404, statusText: '' });
    await fixture.whenStable();
    http.expectNone('/api/v1/festivals/3'); // pas de nouvel appel en boucle
    expect(element.textContent).toContain('Festival introuvable');

    fixture.componentRef.setInput('id', 'abc');
    await fixture.whenStable();
    http.expectNone('/api/v1/festivals/NaN');
    expect(element.textContent).toContain('Festival introuvable');
  });

  it('propose de réessayer après une panne', async () => {
    const { fixture, element, http } = await ouvrir();
    http.expectOne('/api/v1/festivals/3').flush(null, { status: 500, statusText: '' });
    await fixture.whenStable();
    element.querySelector('button')?.click();
    await fixture.whenStable();
    http.expectOne('/api/v1/festivals/3').flush(FESTIVAL);
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent).toContain('Festival du Jeu 2999');
  });
});
