import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Niveau, ZonePlan } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { ZonesPlanPage } from './zones-plan';

const URL_PLAN = '/api/v1/festivals/3/zones-plan';
const HALL_A: ZonePlan = { id: 1, nom: 'Hall A', nbTables: 60, zoneTarifaireId: 7 };
const PETITS: ZonePlan = { id: 2, nom: 'Coin des petits', nbTables: 30, zoneTarifaireId: 9 };
const TARIFAIRES = [
  { id: 7, nom: 'Grand hall', capacite: 120, tablesRestantes: 64 },
  { id: 9, nom: 'Espace enfants', capacite: 30, tablesRestantes: 18 },
];

async function creerPage(niveau: Niveau, plan: ZonePlan[] = [HALL_A, PETITS]) {
  TestBed.configureTestingModule({
    imports: [ZonesPlanPage],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'compte', niveau, tresorier: false });
  const fixture = TestBed.createComponent(ZonesPlanPage);
  fixture.componentRef.setInput('id', '3');
  fixture.detectChanges();
  http.expectOne('/api/v1/festivals').flush({ elements: [], total: 0 });
  http.expectOne('/api/v1/festivals/3/zones-tarifaires').flush(TARIFAIRES);
  http.expectOne(URL_PLAN).flush(plan);
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  const lignes = () =>
    [...element.querySelectorAll('tbody tr')].map((l) => l.textContent?.replace(/\s+/g, ' '));
  return { fixture, element, http, lignes, page: fixture.componentInstance };
}

describe('ZonesPlanPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('montre chaque zone avec sa zone tarifaire, sans rien modifier sous le niveau administrateur', async () => {
    const { element, lignes } = await creerPage(4);
    expect(lignes()[0]).toMatch(/Hall A.*Grand hall.*60/);
    expect(lignes()[1]).toMatch(/Coin des petits.*Espace enfants.*30/);
    expect(element.querySelector('form')).toBeNull();
    expect(element.querySelector('tbody button')).toBeNull();
  });

  it('ajoute une zone rattachée à une zone tarifaire', async () => {
    const { page, http, fixture, lignes } = await creerPage(5);
    page.enregistrer();
    http.expectNone(URL_PLAN); // formulaire vide : rien n'est envoyé
    page['formulaire'].setValue({ nom: '  Hall B ', nbTables: 60, zoneTarifaireId: 7 });
    page.enregistrer();
    const requete = http.expectOne({ method: 'POST', url: URL_PLAN });
    expect(requete.request.body).toEqual({ nom: 'Hall B', nbTables: 60, zoneTarifaireId: 7 });
    requete.flush({ id: 3, nom: 'Hall B', nbTables: 60, zoneTarifaireId: 7 });
    await fixture.whenStable();
    expect(lignes()).toHaveLength(3);
    expect(lignes()[2]).toContain('Hall B');
  });

  it.each([0, -1, 2.5])('refuse %s comme nombre de tables', async (nbTables) => {
    const { page } = await creerPage(5);
    page['formulaire'].setValue({ nom: 'Hall B', nbTables, zoneTarifaireId: 7 });
    expect(page['formulaire'].valid).toBe(false);
  });

  it('modifie une zone et explique un nom déjà pris', async () => {
    const { page, http, fixture, element, lignes } = await creerPage(5);
    page.modifier(HALL_A);
    page['formulaire'].patchValue({ nom: 'Coin des petits', zoneTarifaireId: 9 });
    page.enregistrer();
    http
      .expectOne({ method: 'PUT', url: `${URL_PLAN}/1` })
      .flush({ code: 'NOM_DEJA_UTILISE', message: '…' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('porte déjà ce nom');

    page['formulaire'].patchValue({ nom: 'Entrée' });
    page.enregistrer();
    http
      .expectOne({ method: 'PUT', url: `${URL_PLAN}/1` })
      .flush({ ...HALL_A, nom: 'Entrée', zoneTarifaireId: 9 });
    await fixture.whenStable();
    expect(lignes()[0]).toMatch(/Entrée.*Espace enfants/);
    expect(page['enEdition']()).toBeNull();
  });

  it('demande confirmation, supprime, et explique le refus si des jeux y sont placés (409)', async () => {
    const { page, http, fixture, element, lignes } = await creerPage(5);
    const confirmer = vi.spyOn(window, 'confirm').mockReturnValue(false);
    page.supprimer(HALL_A);
    http.expectNone(`${URL_PLAN}/1`);

    confirmer.mockReturnValue(true);
    page.supprimer(HALL_A);
    http
      .expectOne({ method: 'DELETE', url: `${URL_PLAN}/1` })
      .flush({ code: 'X', message: '…' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Des jeux sont placés');
    expect(lignes()).toHaveLength(2);

    page.supprimer(PETITS);
    http.expectOne({ method: 'DELETE', url: `${URL_PLAN}/2` }).flush(null);
    await fixture.whenStable();
    expect(lignes()).toHaveLength(1);
    expect(element.textContent).toContain('Dernière zone'); // au moins une zone (BF3)
    expect(element.querySelector('[aria-label^="Supprimer"]')).toBeNull();
  });
});
