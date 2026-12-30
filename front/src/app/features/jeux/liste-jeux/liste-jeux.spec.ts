import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Jeu, Niveau } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { ListeJeux } from './liste-jeux';

function jeu(id: number, nom: string, ageMin: number | null): Jeu {
  return {
    id,
    nom,
    auteurs: null,
    editeur: { id: 1, nom: 'Démo' },
    distributeur: null,
    type: null,
    ageMin,
    ageMax: null,
    nbJoueursMin: 2,
    nbJoueursMax: 4,
  };
}

async function creerPage(niveau: Niveau) {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'x', niveau, tresorier: false });
  const fixture = TestBed.createComponent(ListeJeux);
  fixture.componentRef.setInput('editeurId', 1);
  await fixture.whenStable();
  http.expectOne('/api/v1/types-jeu').flush([]);
  http
    .expectOne('/api/v1/jeux?editeur=1&page=1&taille=100')
    .flush({ elements: [jeu(1, 'Azul', null), jeu(2, 'Boop', 14), jeu(3, 'Cartes', 8)], total: 3 });
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  const noms = () => [...element.querySelectorAll('tbody th')].map((c) => c.textContent?.trim());
  return { fixture, http, element, noms, page: fixture.componentInstance };
}

describe('ListeJeux', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.inject(HttpTestingController).verify();
  });

  it('trie dans les deux sens, valeurs non renseignées à la fin', async () => {
    const { fixture, noms, page } = await creerPage(2);
    page['trier']('ageMin');
    await fixture.whenStable();
    expect(noms()).toEqual(['Cartes', 'Boop', 'Azul']);
    page['trier']('ageMin');
    await fixture.whenStable();
    expect(noms()).toEqual(['Boop', 'Cartes', 'Azul']);
  });

  it('ne supprime rien sans confirmation', async () => {
    const { http, page } = await creerPage(2);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    page['supprimer'](jeu(1, 'Azul', null));
    http.expectNone('/api/v1/jeux/1');
  });

  it('retire le jeu après confirmation', async () => {
    const { fixture, http, noms, page } = await creerPage(2);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    page['supprimer'](jeu(1, 'Azul', null));
    http.expectOne('/api/v1/jeux/1').flush(null);
    await fixture.whenStable();
    expect(noms()).toEqual(['Boop', 'Cartes']);
  });

  it('cache l’ajout et la suppression à un simple membre', async () => {
    const { element } = await creerPage(1);
    expect(element.querySelector('form')).toBeNull();
    expect(element.textContent).not.toContain('Supprimer');
  });
});
