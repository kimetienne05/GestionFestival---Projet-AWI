import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Festival } from '../../core/models/api.types';
import { CarteFestival } from './carte-festival';

registerLocaleData(localeFr);

const FESTIVAL: Festival = {
  id: 3,
  nom: 'Festival du Jeu 2027',
  lieu: 'Montpellier',
  dateDebut: '2027-03-12',
  dateFin: '2027-03-14',
  creeLe: '2026-11-02T10:00:00Z',
  estArchive: false,
  zones: [
    { id: 7, nom: 'Grand hall', capacite: 120, tablesRestantes: 64 },
    { id: 8, nom: 'Mezzanine', capacite: 40, tablesRestantes: 0 },
  ],
};

async function afficher(festival: Festival, choisissable = false) {
  TestBed.configureTestingModule({
    imports: [CarteFestival],
    providers: [{ provide: LOCALE_ID, useValue: 'fr' }],
  });
  const fixture = TestBed.createComponent(CarteFestival);
  fixture.componentRef.setInput('festival', festival);
  fixture.componentRef.setInput('choisissable', choisissable);
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('CarteFestival', () => {
  it('affiche « Complet » et « En cours de gestion » côte à côte, sans que l’un masque l’autre', async () => {
    TestBed.configureTestingModule({
      imports: [CarteFestival],
      providers: [{ provide: LOCALE_ID, useValue: 'fr' }],
    });
    const fixture = TestBed.createComponent(CarteFestival);
    fixture.componentRef.setInput('festival', {
      ...FESTIVAL,
      estArchive: true,
      zones: [{ id: 8, nom: 'Mezzanine', capacite: 40, tablesRestantes: 0 }],
    });
    fixture.componentRef.setInput('courant', true);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    for (const etiquette of ['courant', 'complet', 'archive']) {
      expect(element.querySelector(`[data-test="${etiquette}"]`)).not.toBeNull();
    }
  });

  it('affiche l’étiquette « Archivé » seulement pour un festival archivé', async () => {
    expect((await afficher(FESTIVAL)).querySelector('[data-test="archive"]')).toBeNull();
    TestBed.resetTestingModule();
    const element = await afficher({ ...FESTIVAL, estArchive: true });
    expect(element.querySelector('[data-test="archive"]')?.textContent).toContain('Archivé');
  });

  it('affiche les tables disponibles au total et par zone', async () => {
    const element = await afficher(FESTIVAL);
    expect(element.querySelector('[data-test="total"]')?.textContent).toContain('64');
    expect(element.querySelector('[data-test="total"]')?.textContent).toContain('sur 160');
    expect(element.querySelectorAll('[data-test="zone"]').length).toBe(2);
    expect(element.textContent).toContain('Du 12 mars au 14 mars 2027');
  });

  it('indique « Complet » quand aucune table ne reste', async () => {
    const complet = {
      ...FESTIVAL,
      zones: FESTIVAL.zones.map((z) => ({ ...z, tablesRestantes: 0 })),
    };
    const element = await afficher(complet);
    expect(element.querySelector('[data-test="complet"]')?.textContent).toContain('Complet');
  });

  it('un clic sur la carte la choisit comme festival courant (#64)', async () => {
    TestBed.configureTestingModule({
      imports: [CarteFestival],
      providers: [{ provide: LOCALE_ID, useValue: 'fr' }],
    });
    const fixture = TestBed.createComponent(CarteFestival);
    fixture.componentRef.setInput('festival', FESTIVAL);
    fixture.componentRef.setInput('choisissable', true);
    const choix: number[] = [];
    fixture.componentInstance.choisir.subscribe((id) => choix.push(id));
    await fixture.whenStable();
    const bouton = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-test="choisir"]',
    );
    expect(bouton?.getAttribute('aria-label')).toBe('Gérer le festival Festival du Jeu 2027');
    bouton?.click();
    expect(choix).toEqual([3]);
  });

  it('mène le visiteur à la page du festival, et marque un festival passé « Terminé »', async () => {
    TestBed.configureTestingModule({
      imports: [CarteFestival],
      providers: [{ provide: LOCALE_ID, useValue: 'fr' }, provideRouter([])],
    });
    const fixture = TestBed.createComponent(CarteFestival);
    const element = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('festival', {
      ...FESTIVAL,
      dateDebut: '2999-03-12',
      dateFin: '2999-03-14',
    });
    fixture.componentRef.setInput('consultable', true);
    await fixture.whenStable();
    expect(element.querySelector('[data-test="consulter"]')?.getAttribute('href')).toBe(
      '/festivals/3',
    );
    expect(element.querySelector('[data-test="termine"]')).toBeNull();
    expect(element.querySelector('[data-test="total"]')).not.toBeNull();

    fixture.componentRef.setInput('festival', {
      ...FESTIVAL,
      dateDebut: '2020-03-12',
      dateFin: '2020-03-14',
    });
    await fixture.whenStable();
    expect(element.querySelector('[data-test="termine"]')).not.toBeNull();
    expect(element.querySelector('[data-test="total"]')).toBeNull();
  });

  it('ne propose de gérer le festival qu’à un compte connecté', async () => {
    expect((await afficher(FESTIVAL, false)).querySelector('button')).toBeNull();
    TestBed.resetTestingModule();
    expect((await afficher(FESTIVAL, true)).querySelector('button')?.textContent).toContain(
      'Gérer ce festival',
    );
  });
});
