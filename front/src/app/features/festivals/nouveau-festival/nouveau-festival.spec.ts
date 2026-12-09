import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NouveauFestivalPage } from './nouveau-festival';

async function creerPage() {
  localStorage.clear();
  TestBed.configureTestingModule({
    imports: [NouveauFestivalPage],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(NouveauFestivalPage);
  // La page charge la liste des festivals, proposée pour la copie.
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
  const page = fixture.componentInstance;
  return {
    fixture,
    page,
    http,
    formulaire: page['formulaire'],
    element: fixture.nativeElement as HTMLElement,
  };
}

const INFOS = {
  nom: 'Festival du Jeu 2028',
  lieu: 'Montpellier, Corum',
  dateDebut: '2028-03-10',
  dateFin: '2028-03-12',
};

describe('NouveauFestivalPage', () => {
  it('n’envoie rien tant que le formulaire est incomplet', async () => {
    const { page, http, fixture, element } = await creerPage();
    page.creer();
    await fixture.whenStable();
    http.expectNone({ method: 'POST', url: '/api/v1/festivals' });
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'Certains champs sont à corriger',
    );
  });

  it('refuse un dernier jour avant le premier', async () => {
    const { formulaire } = await creerPage();
    formulaire.patchValue({ dateDebut: '2028-03-12', dateFin: '2028-03-10' });
    expect(formulaire.hasError('datesInversees')).toBe(true);
  });

  it('envoie le festival et ses zones au format de l’API, puis en fait le festival courant', async () => {
    const { page, http, formulaire } = await creerPage();
    const naviguer = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    formulaire.patchValue({
      ...INFOS,
      surfaceTotaleM2: 3600,
      tailleTableM2: 4,
      proposeRepas: true,
    });
    formulaire.controls.prixRepas.setValue('14');
    page.ajouterZone();
    formulaire.controls.zones.at(0).patchValue({
      nom: 'Grand hall',
      capacite: 130,
      prixTable: '125,5',
      remisePrecommandePct: 10,
      dateLimiteRemise: '2027-12-31',
    });
    formulaire.controls.zones
      .at(1)
      .patchValue({ nom: 'Mezzanine', capacite: 40, prixTable: '150' });
    page.creer();

    const requete = http.expectOne({ method: 'POST', url: '/api/v1/festivals' });
    expect(requete.request.body).toEqual({
      ...INFOS,
      surfaceTotaleM2: 3600,
      tailleTableM2: 4,
      prixRepas: '14.00',
      zones: [
        {
          nom: 'Grand hall',
          capacite: 130,
          prixTable: '125.50',
          prixM2: '27.89', // proposé : 125,50 / 4,5
          remisePrecommandePct: 10,
          dateLimiteRemise: '2027-12-31',
        },
        {
          nom: 'Mezzanine',
          capacite: 40,
          prixTable: '150.00',
          prixM2: '33.33',
          remisePrecommandePct: 0,
          dateLimiteRemise: null,
        },
      ],
    });
    requete.flush(
      { id: 9, ...INFOS, creeLe: '2026-11-26T10:00:00Z', zones: [] },
      { status: 201, statusText: '' },
    );
    http.expectOne('/api/v1/festivals').flush({ elements: [], total: 0 }); // rechargement de la liste
    expect(localStorage.getItem('festival-courant')).toBe('9');
    expect(naviguer).toHaveBeenCalledWith('/festivals');
  });

  it('affiche autant de zones que le nombre saisi, et garde les zones déjà remplies', async () => {
    const { formulaire, fixture, element } = await creerPage();
    formulaire.controls.zones.at(0).patchValue({ nom: 'Grand hall' });
    formulaire.controls.nombreZones.setValue(3);
    await fixture.whenStable();
    expect(formulaire.controls.zones.length).toBe(3);
    expect(element.querySelectorAll('[id^="zone-nom-"]').length).toBe(3);
    formulaire.controls.nombreZones.setValue(1);
    expect(formulaire.controls.zones.length).toBe(1);
    expect(formulaire.controls.zones.at(0).value.nom).toBe('Grand hall');
  });

  it('propose le prix au m² (prix de la table / 4,5) sans écraser une saisie manuelle', async () => {
    const { formulaire } = await creerPage();
    const zone = formulaire.controls.zones.at(0);
    zone.controls.prixTable.setValue('90');
    expect(zone.controls.prixM2.value).toBe('20,00');
    zone.controls.prixM2.setValue('25');
    zone.controls.prixM2.markAsDirty();
    zone.controls.prixTable.setValue('180');
    expect(zone.controls.prixM2.value).toBe('25');
  });

  it('envoie prixRepas à null quand le festival ne propose pas de repas', async () => {
    const { page, http, formulaire } = await creerPage();
    formulaire.patchValue({ ...INFOS, surfaceTotaleM2: 100, tailleTableM2: 4 });
    formulaire.controls.zones.at(0).patchValue({ nom: 'A', capacite: 10, prixTable: '45' });
    expect(formulaire.controls.prixRepas.enabled).toBe(false);
    page.creer();
    const corps = http.expectOne({ method: 'POST', url: '/api/v1/festivals' }).request.body;
    expect(corps.prixRepas).toBeNull();
    expect(corps.zones[0].prixM2).toBe('10.00');
  });

  it('en copie, n’envoie que les informations et le festival source', async () => {
    const { page, http, formulaire } = await creerPage();
    formulaire.controls.depart.setValue('copie');
    formulaire.patchValue({ ...INFOS, copieDe: 3 });
    page.creer();
    expect(http.expectOne({ method: 'POST', url: '/api/v1/festivals' }).request.body).toEqual({
      ...INFOS,
      copieDe: 3,
    });
  });

  it('explique un nom déjà pris (409)', async () => {
    const { page, http, formulaire, fixture, element } = await creerPage();
    formulaire.controls.depart.setValue('copie');
    formulaire.patchValue({ ...INFOS, copieDe: 3 });
    page.creer();
    http
      .expectOne({ method: 'POST', url: '/api/v1/festivals' })
      .flush({ code: 'NOM_DEJA_UTILISE', message: '' }, { status: 409, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'Un festival porte déjà ce nom',
    );
  });
});
