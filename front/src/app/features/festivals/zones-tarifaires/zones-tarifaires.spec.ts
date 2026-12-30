import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ZoneTarifaire } from '../../../core/models/api.types';
import { ZonesTarifairesPage } from './zones-tarifaires';

const MEZZANINE: ZoneTarifaire = {
  id: 8,
  nom: 'Mezzanine',
  capacite: 40,
  tablesRestantes: 3, // 37 tables réservées
  prixTable: '150.00',
  prixM2: '33.33',
  remisePrecommandePct: 0,
  dateLimiteRemise: null,
  nbReservations: 2,
};

async function creerPage() {
  TestBed.configureTestingModule({
    imports: [ZonesTarifairesPage],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(ZonesTarifairesPage);
  fixture.componentRef.setInput('id', '3');
  fixture.detectChanges();
  http.expectOne('/api/v1/festivals').flush({ elements: [], total: 0 });
  http.expectOne('/api/v1/festivals/3/zones-tarifaires').flush([MEZZANINE]);
  await fixture.whenStable();
  const page = fixture.componentInstance;
  return { fixture, page, http, edition: page['edition'] };
}

describe('ZonesTarifairesPage : modification d’une zone', () => {
  it('préremplit le formulaire et refuse une capacité sous les tables réservées', async () => {
    const { page, edition } = await creerPage();
    page.modifier(MEZZANINE);
    expect(edition.getRawValue()).toMatchObject({
      nom: 'Mezzanine',
      capacite: 40,
      prixTable: '150,00',
    });
    edition.controls.capacite.setValue(36);
    expect(edition.controls.capacite.hasError('capaciteInsuffisante')).toBe(true);
    edition.controls.capacite.setValue(37);
    expect(edition.controls.capacite.valid).toBe(true);
  });

  it('envoie la zone modifiée au format de l’API et met le tableau à jour', async () => {
    const { page, http, edition, fixture } = await creerPage();
    page.modifier(MEZZANINE);
    edition.patchValue({
      capacite: 50,
      prixTable: '160',
      prixM2: '35,5',
      remisePrecommandePct: 10,
    });
    page.enregistrer();

    const requete = http.expectOne({
      method: 'PUT',
      url: '/api/v1/festivals/3/zones-tarifaires/8',
    });
    expect(requete.request.body).toEqual({
      nom: 'Mezzanine',
      capacite: 50,
      prixTable: '160.00',
      prixM2: '35.50',
      remisePrecommandePct: 10,
      dateLimiteRemise: null,
    });
    requete.flush({ ...MEZZANINE, capacite: 50, tablesRestantes: 13, prixTable: '160.00' });
    http.expectOne('/api/v1/festivals').flush({ elements: [], total: 0 }); // cartes rechargées
    await fixture.whenStable();
    expect(page['zones']()[0]).toMatchObject({ capacite: 50, tablesRestantes: 13 });
    expect(page['enEdition']()).toBeNull();
  });

  it('recharge les zones et ferme la modification quand on change de festival', async () => {
    const { page, http, fixture } = await creerPage();
    page.modifier(MEZZANINE);
    fixture.componentRef.setInput('id', '2');
    fixture.detectChanges();
    expect(page['enEdition']()).toBeNull();
    http
      .expectOne('/api/v1/festivals/2/zones-tarifaires')
      .flush([{ ...MEZZANINE, id: 5, nom: 'Salle principale' }]);
    await fixture.whenStable();
    expect(page['zones']().map((z) => z.nom)).toEqual(['Salle principale']);
  });

  it('vide le formulaire d’ajout quand on change de festival', async () => {
    const { page, http, fixture } = await creerPage();
    const formulaire = page['formulaire'];
    formulaire.setValue({ nom: 'Terrasse', capacite: 10, prixTable: '120', prixM2: '30' });
    formulaire.markAllAsTouched();
    formulaire.controls.prixM2.markAsDirty();
    fixture.componentRef.setInput('id', '2');
    fixture.detectChanges();
    http.expectOne('/api/v1/festivals/2/zones-tarifaires').flush([]);
    await fixture.whenStable();
    expect(formulaire.getRawValue()).toEqual({
      nom: '',
      capacite: null,
      prixTable: '',
      prixM2: '',
    });
    expect(formulaire.touched).toBe(false);
    expect(formulaire.dirty).toBe(false);
  });
});
