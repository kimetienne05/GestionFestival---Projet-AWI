import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FestivalDetaille } from '../../../core/models/api.types';
import { ModifierFestivalPage } from './modifier-festival';

const FESTIVAL: FestivalDetaille = {
  id: 3,
  nom: 'Festival du Jeu 2027',
  lieu: 'Montpellier, Corum',
  dateDebut: '2027-03-12',
  dateFin: '2027-03-14',
  creeLe: '2026-11-02T10:00:00Z',
  estArchive: false,
  zones: [{ id: 7, nom: 'Grand hall', capacite: 120, tablesRestantes: 64 }],
  surfaceTotaleM2: 3500,
  tailleTableM2: 4,
  prixRepas: '13.50',
};

async function creerPage(festival: FestivalDetaille = FESTIVAL) {
  TestBed.configureTestingModule({
    imports: [ModifierFestivalPage],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(ModifierFestivalPage);
  fixture.componentRef.setInput('id', String(festival.id));
  fixture.detectChanges();
  http.expectOne('/api/v1/festivals/3').flush(festival);
  await fixture.whenStable();
  const page = fixture.componentInstance;
  return { fixture, page, http, formulaire: page['formulaire'] };
}

describe('ModifierFestivalPage', () => {
  it('préremplit le formulaire avec le festival', async () => {
    const { formulaire } = await creerPage();
    expect(formulaire.getRawValue()).toMatchObject({
      nom: 'Festival du Jeu 2027',
      surfaceTotaleM2: 3500,
      proposeRepas: true,
      prixRepas: '13,50',
    });
    expect(formulaire.controls.prixRepas.enabled).toBe(true);
  });

  it('charge le nouveau festival quand l’adresse change, et abandonne la requête précédente', async () => {
    const { fixture, http, formulaire } = await creerPage();
    fixture.componentRef.setInput('id', '4');
    fixture.detectChanges();
    const abandonnee = http.expectOne('/api/v1/festivals/4');
    fixture.componentRef.setInput('id', '5');
    fixture.detectChanges();
    expect(abandonnee.cancelled).toBe(true);
    http.expectOne('/api/v1/festivals/5').flush({ ...FESTIVAL, id: 5, nom: 'Festival 5' });
    await fixture.whenStable();
    expect(formulaire.getRawValue().nom).toBe('Festival 5');
  });

  it('désactive le prix du repas pour un festival sans repas', async () => {
    const { formulaire } = await creerPage({ ...FESTIVAL, prixRepas: null });
    expect(formulaire.controls.proposeRepas.value).toBe(false);
    expect(formulaire.controls.prixRepas.disabled).toBe(true);
  });

  it('envoie le festival modifié au format de l’API, puis revient à la liste', async () => {
    const { page, http, formulaire, fixture } = await creerPage();
    const navigation = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    formulaire.patchValue({ lieu: '  Nîmes  ', proposeRepas: false });
    page.enregistrer();

    const requete = http.expectOne({ method: 'PUT', url: '/api/v1/festivals/3' });
    expect(requete.request.body).toEqual({
      nom: 'Festival du Jeu 2027',
      lieu: 'Nîmes',
      dateDebut: '2027-03-12',
      dateFin: '2027-03-14',
      surfaceTotaleM2: 3500,
      tailleTableM2: 4,
      prixRepas: null,
    });
    requete.flush({ ...FESTIVAL, lieu: 'Nîmes', prixRepas: null });
    http.expectOne('/api/v1/festivals').flush({ elements: [], total: 0 }); // liste rechargée
    await fixture.whenStable();
    expect(navigation).toHaveBeenCalledWith('/festivals');
  });

  it('verrouille la taille de table et impose une surface minimale quand des tables sont réservées', async () => {
    // 120 - 64 = 56 tables réservées, de 4 m² : 224 m² au moins.
    const { formulaire, fixture } = await creerPage();
    expect(formulaire.controls.tailleTableM2.disabled).toBe(true);
    formulaire.controls.surfaceTotaleM2.setValue(223);
    expect(formulaire.controls.surfaceTotaleM2.hasError('surfaceInsuffisante')).toBe(true);
    formulaire.controls.surfaceTotaleM2.setValue(224);
    expect(formulaire.controls.surfaceTotaleM2.valid).toBe(true);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Au moins 224 m²');
  });

  it('laisse la taille de table modifiable sans réservation', async () => {
    const { formulaire } = await creerPage({
      ...FESTIVAL,
      zones: [{ id: 7, nom: 'Grand hall', capacite: 120, tablesRestantes: 120 }],
    });
    expect(formulaire.controls.tailleTableM2.enabled).toBe(true);
    formulaire.controls.surfaceTotaleM2.setValue(1);
    expect(formulaire.controls.surfaceTotaleM2.valid).toBe(true);
  });

  it('archive le festival sans quitter la page', async () => {
    const { page, http, fixture } = await creerPage();
    page.basculerArchivage();
    const requete = http.expectOne({ method: 'PATCH', url: '/api/v1/festivals/3/archivage' });
    expect(requete.request.body).toEqual({ estArchive: true });
    requete.flush({ ...FESTIVAL, estArchive: true });
    http.expectOne('/api/v1/festivals').flush({ elements: [], total: 0 }); // liste rechargée
    await fixture.whenStable();
    expect(page['festival']()?.estArchive).toBe(true);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Désarchiver');
  });

  it('supprime le festival après confirmation, puis revient à la liste', async () => {
    const { page, http, fixture } = await creerPage();
    const navigation = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(true);
    page.supprimer();
    expect(confirmation).toHaveBeenCalledWith(expect.stringContaining('Festival du Jeu 2027'));
    http
      .expectOne({ method: 'DELETE', url: '/api/v1/festivals/3' })
      .flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/v1/festivals').flush({ elements: [], total: 0 }); // liste rechargée
    await fixture.whenStable();
    expect(navigation).toHaveBeenCalledWith('/festivals');
  });

  it('ne supprime rien sans confirmation', async () => {
    const { page, http } = await creerPage();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    page.supprimer();
    http.expectNone({ method: 'DELETE', url: '/api/v1/festivals/3' });
  });

  it('explique le refus quand le festival a des réservations (409)', async () => {
    const { page, http, fixture } = await creerPage();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    page.supprimer();
    http
      .expectOne({ method: 'DELETE', url: '/api/v1/festivals/3' })
      .flush({ code: 'FESTIVAL_RESERVE', message: '…' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'il ne peut pas être supprimé',
    );
    expect(page['suppression']()).toBe(false);
  });

  it('affiche un message clair si le nom est déjà pris', async () => {
    const { page, http, fixture } = await creerPage();
    page.enregistrer();
    http
      .expectOne({ method: 'PUT', url: '/api/v1/festivals/3' })
      .flush({ code: 'NOM_DEJA_UTILISE', message: '…' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent,
    ).toContain('Un autre festival porte déjà ce nom');
  });
});
