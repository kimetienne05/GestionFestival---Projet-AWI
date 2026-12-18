import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Niveau, Structure } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { ListeStructures } from './liste-structures';

function structure(id: number, nom: string, champs: Partial<Structure> = {}): Structure {
  return {
    id,
    nom,
    email: null,
    telephone: null,
    adresse: null,
    ville: null,
    pays: null,
    logoUrl: null,
    estEditeur: false,
    estDistributeur: false,
    estExposant: false,
    estAssociation: false,
    clientDouteux: false,
    ...champs,
  };
}

const STRUCTURES = [
  structure(1, 'Repos Production', { ville: 'Bruxelles', estEditeur: true }),
  structure(2, 'Asmodee', { ville: 'Guyancourt', estEditeur: true, estExposant: true }),
  structure(3, 'Écusson', { ville: 'Montpellier', estExposant: true, clientDouteux: true }),
  structure(4, 'Blackrock', { estDistributeur: true }),
];

const URL = '/api/v1/structures';

async function creerPage(niveau: Niveau = 4, total = STRUCTURES.length) {
  TestBed.configureTestingModule({
    imports: [ListeStructures],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'claire', niveau, tresorier: false });
  const fixture = TestBed.createComponent(ListeStructures);
  TestBed.tick();
  const premiere = http.expectOne((r) => r.url === URL);
  premiere.flush({ elements: STRUCTURES, total });
  await fixture.whenStable();
  const page = fixture.componentInstance;
  /** Paramètres de la requête suivante envoyée à l'API (après un changement de critère). */
  const requeteSuivante = (): Record<string, string | null> => {
    TestBed.tick();
    const requete = http.expectOne((r) => r.url === URL);
    const p = requete.request.params;
    const params = Object.fromEntries(p.keys().map((k) => [k, p.get(k)]));
    requete.flush({ elements: [], total: 0 });
    return params;
  };
  const texte = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  return { fixture, page, http, premiere, requeteSuivante, texte };
}

describe('ListeStructures', () => {
  afterEach(() => vi.useRealTimers());

  it('demande la première page selon les conventions du DAT (taille 25, tri par nom)', async () => {
    const { premiere } = await creerPage();
    const p = premiere.request.params;
    expect(p.get('page')).toBe('1');
    expect(p.get('taille')).toBe('25');
    expect(p.get('tri')).toBe('nom');
    expect(p.get('ordre')).toBe('asc');
    expect(p.has('role')).toBe(false);
    expect(p.has('recherche')).toBe(false);
  });

  it('affiche les structures renvoyées par l’API, dans son ordre', async () => {
    const { fixture, texte } = await creerPage();
    fixture.detectChanges();
    const noms = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody th a')].map(
      (a) => a.textContent?.trim(),
    );
    expect(noms).toEqual(STRUCTURES.map((s) => s.nom));
    expect(texte()).toContain('4 structures');
  });

  it('fait trier l’API par ville, puis dans l’autre sens', async () => {
    const { page, requeteSuivante } = await creerPage();
    page['trierPar']('ville');
    expect(requeteSuivante()).toMatchObject({ tri: 'ville', ordre: 'asc', page: '1' });
    page['trierPar']('ville');
    expect(requeteSuivante()).toMatchObject({ tri: 'ville', ordre: 'desc' });
  });

  it('filtre par rôle dans l’API et revient à la première page', async () => {
    const { page, requeteSuivante } = await creerPage(4, 60);
    page['allerA'](2);
    expect(requeteSuivante()).toMatchObject({ page: '2' });
    page['choisirRole']('exposant');
    expect(requeteSuivante()).toMatchObject({ role: 'exposant', page: '1' });
    page['choisirRole'](null);
    expect(requeteSuivante()['role']).toBeUndefined();
  });

  it('envoie la recherche à l’API après la saisie, pas à chaque touche', async () => {
    const { page, http, requeteSuivante } = await creerPage();
    vi.useFakeTimers();
    page['rechercher']({ target: { value: 'ecu' } } as unknown as Event);
    page['rechercher']({ target: { value: 'ecusson' } } as unknown as Event);
    TestBed.tick();
    http.expectNone((r) => r.url === URL);
    vi.advanceTimersByTime(300);
    expect(requeteSuivante()).toMatchObject({ recherche: 'ecusson', page: '1' });
  });

  it('calcule le nombre de pages à partir du total et borne la navigation', async () => {
    const { page, requeteSuivante } = await creerPage(4, 60);
    expect(page['nombrePages']()).toBe(3);
    page['allerA'](9);
    expect(requeteSuivante()).toMatchObject({ page: '3' });
  });

  it('affiche « Client douteux » et le bouton de création au commercial', async () => {
    const { texte } = await creerPage(4);
    expect(texte()).toContain('Client douteux');
    expect(texte()).toContain('Nouvelle structure');
  });

  it('n’affiche pas le bouton de création au membre', async () => {
    const { texte } = await creerPage(1);
    expect(texte()).not.toContain('Nouvelle structure');
  });
});
