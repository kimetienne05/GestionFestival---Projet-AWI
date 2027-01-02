import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { JeuFestival } from '../../../core/models/api.types';
import { FestivalService } from '../../festivals/festival.service';
import { ListeJeuxFestival } from './liste-jeux-festival';

const URL = '/api/v1/festivals/7/jeux';

const JEUX: JeuFestival[] = [
  {
    id: 1,
    jeuId: 10,
    nom: 'Azul',
    auteurs: 'Michael Kiesling',
    editeur: { id: 2, nom: 'Next Move' },
    zonePlan: { id: 3, nom: 'Hall A' },
  },
  {
    id: 2,
    jeuId: 11,
    nom: 'Dixit',
    auteurs: null,
    editeur: { id: 4, nom: 'Libellud' },
    zonePlan: null,
  },
];

async function creerPage() {
  TestBed.configureTestingModule({
    imports: [ListeJeuxFestival],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(FestivalService).charger();
  http.expectOne('/api/v1/festivals').flush({
    elements: [{ id: 7, nom: 'Festival 2027', creeLe: '2026-01-01T00:00:00Z' }],
    total: 1,
  });
  const fixture = TestBed.createComponent(ListeJeuxFestival);
  TestBed.tick();
  const premiere = http.expectOne((r) => r.url === URL);
  premiere.flush({ elements: JEUX, total: JEUX.length });
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  return { page: fixture.componentInstance, http, premiere, element };
}

describe('ListeJeuxFestival', () => {
  it('demande les jeux du festival courant, triés par nom', async () => {
    const { premiere } = await creerPage();
    expect(premiere.request.params.get('tri')).toBe('nom');
    expect(premiere.request.params.get('ordre')).toBe('asc');
  });

  it('signale les jeux sans zone du plan', async () => {
    const { element } = await creerPage();
    const lignes = element.querySelectorAll('tbody tr');
    expect(lignes[0]!.textContent).toContain('Hall A');
    expect(lignes[1]!.textContent).toContain('Non placé');
  });

  it('propose les quatre tris et les demande à l’API', async () => {
    const { page, http, element } = await creerPage();
    expect(element.querySelectorAll('thead button').length).toBe(4);
    for (const tri of ['auteur', 'editeur', 'zone'] as const) {
      page['trierPar'](tri);
      TestBed.tick();
      const requete = http.expectOne((r) => r.url === URL);
      expect(requete.request.params.get('tri')).toBe(tri);
      requete.flush({ elements: JEUX, total: JEUX.length });
    }
  });
});