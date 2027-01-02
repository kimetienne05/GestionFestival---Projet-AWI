import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Compte } from '../../../core/models/api.types';
import { ListeComptes } from './liste-comptes';

const COMPTES: Compte[] = [
  { id: 1, login: 'admin', niveau: 5, estTresorier: false, actif: true },
  { id: 2, login: 'paul', niveau: 1, estTresorier: true, actif: false },
];

async function creerPage() {
  TestBed.configureTestingModule({
    imports: [ListeComptes],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(ListeComptes);
  TestBed.tick();
  const requete = http.expectOne((r) => r.url === '/api/v1/utilisateurs');
  return { fixture, http, requete, element: fixture.nativeElement as HTMLElement };
}

describe('ListeComptes', () => {
  it('affiche le niveau, le trésorier et l’état de chaque compte', async () => {
    const { fixture, requete, element } = await creerPage();
    expect(requete.request.params.get('page')).toBe('1');
    requete.flush({ elements: COMPTES, total: 2 });
    await fixture.whenStable();
    const lignes = [...element.querySelectorAll('tbody tr')].map((ligne) =>
      [...ligne.querySelectorAll('td')].map((cellule) => cellule.textContent?.trim()),
    );
    expect(lignes).toEqual([
      ['5 · Administrateur', 'Non', 'Actif'],
      ['1 · Membre de l’organisation', 'Oui', 'Désactivé'],
    ]);
  });

  it('demande la page suivante à l’API', async () => {
    const { fixture, http, requete } = await creerPage();
    requete.flush({ elements: COMPTES, total: 30 });
    await fixture.whenStable();
    fixture.componentInstance['allerA'](2);
    TestBed.tick();
    const suivante = http.expectOne((r) => r.url === '/api/v1/utilisateurs');
    expect(suivante.request.params.get('page')).toBe('2');
  });

  it('explique un refus et permet de réessayer', async () => {
    const { fixture, http, requete, element } = await creerPage();
    requete.flush({ code: 'DROITS_INSUFFISANTS', message: '' }, { status: 403, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('administrateur');
    element.querySelector<HTMLButtonElement>('button')?.click();
    http.expectOne((r) => r.url === '/api/v1/utilisateurs');
  });

  it('ignore la réponse d’une page quand une autre a été demandée ensuite', async () => {
    const { fixture, http, requete, element } = await creerPage();
    requete.flush({ elements: COMPTES, total: 60 });
    await fixture.whenStable();
    fixture.componentInstance['allerA'](2);
    TestBed.tick();
    const deuxieme = http.expectOne((r) => r.params.get('page') === '2');
    fixture.componentInstance['allerA'](3);
    TestBed.tick();
    expect(deuxieme.cancelled).toBe(true);
    http
      .expectOne((r) => r.params.get('page') === '3')
      .flush({ elements: [{ ...COMPTES[0], login: 'zoe' }], total: 60 });
    await fixture.whenStable();
    expect(element.querySelector('tbody')?.textContent).toContain('zoe');
  });
});
