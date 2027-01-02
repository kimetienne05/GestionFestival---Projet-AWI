import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Contact, Niveau, Structure } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { FicheStructure } from './fiche-structure';

const ASMODEE: Structure = {
  id: 1,
  nom: 'Asmodee',
  email: 'salons@asmodee.example',
  telephone: null,
  adresse: null,
  ville: 'Guyancourt',
  pays: 'France',
  logoUrl: null,
  estEditeur: true,
  estDistributeur: false,
  estExposant: true,
  estAssociation: false,
  clientDouteux: false,
};

const PAUL: Contact = {
  id: 1,
  structureId: 1,
  prenom: 'Paul',
  nom: 'Martin',
  fonction: null,
  email: 'paul.martin@asmodee.example',
  telMobile: '06 12 34 56 78',
  telFixe: null,
};

async function creerPage(niveau: Niveau, id?: string, tresorier = false) {
  TestBed.configureTestingModule({
    imports: [FicheStructure],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'x', niveau, tresorier });
  const fixture = TestBed.createComponent(FicheStructure);
  if (id) fixture.componentRef.setInput('id', id);
  await fixture.whenStable();
  if (id) {
    http.expectOne(`/api/v1/structures/${id}`).flush(ASMODEE);
    await fixture.whenStable();
  }
  const element = fixture.nativeElement as HTMLElement;
  return { fixture, http, element, page: fixture.componentInstance };
}

describe('FicheStructure', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('refuse de créer une structure sans nom et signale le champ', async () => {
    const { fixture, element, page } = await creerPage(4);
    page.enregistrer();
    await fixture.whenStable();
    expect(element.querySelector('#nom')?.getAttribute('aria-invalid')).toBe('true');
    expect(element.textContent).toContain('Saisissez le nom de la structure');
    // Pas de contacts tant que la structure n'existe pas.
    expect(element.textContent).not.toContain('Contacts');
  });

  it('confirme la création sur la fiche, puis l’ajout d’un contact', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'structures/nouvelle', component: FicheStructure },
            { path: 'structures/:id', component: FicheStructure },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(SessionService).restaurer().subscribe();
    http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'x', niveau: 4, tresorier: false });
    const harnais = await RouterTestingHarness.create();
    const creation = await harnais.navigateByUrl('/structures/nouvelle', FicheStructure);
    creation['formulaire'].patchValue({ nom: 'Asmodee' });
    creation.enregistrer();
    http.expectOne({ method: 'POST', url: '/api/v1/structures' }).flush(ASMODEE);
    http
      .expectOne((r) => r.method === 'GET' && r.url === '/api/v1/structures')
      .flush({
        elements: [ASMODEE],
        total: 1,
      });
    await harnais.fixture.whenStable();
    http.expectOne('/api/v1/structures/1').flush(ASMODEE);
    http.expectOne('/api/v1/structures/1/contacts').flush([]);
    await harnais.fixture.whenStable();
    const element = harnais.routeNativeElement!;
    expect(element.textContent).toContain('La structure « Asmodee » est enregistrée.');

    const fiche = harnais.routeDebugElement!.componentInstance as FicheStructure;
    fiche['formulaireContact'].patchValue({ prenom: 'Paul', nom: 'Martin' });
    fiche.enregistrerContact();
    http.expectOne({ method: 'POST', url: '/api/v1/structures/1/contacts' }).flush(PAUL);
    await harnais.fixture.whenStable();
    expect(element.textContent).toContain('Le contact Paul Martin est enregistré.');
    expect(element.textContent).not.toContain('Étape 2 sur 2');
  });

  it('refuse un logo dont l’adresse n’est pas en https', async () => {
    const { page } = await creerPage(4);
    const logo = page['formulaire'].controls.logoUrl;
    logo.setValue('http://exemple.test/logo.png');
    expect(logo.valid).toBe(false);
    logo.setValue('https://exemple.test/logo.png');
    expect(logo.valid).toBe(true);
    logo.setValue('');
    expect(logo.valid).toBe(true);
  });

  it('n’annonce pas de création quand on ouvre une fiche existante', async () => {
    const { http, element } = await creerPage(4, '1');
    http.expectOne('/api/v1/structures/1/contacts').flush([]);
    expect(element.textContent).not.toContain('est enregistrée');
  });

  it('affiche les contacts avec des liens cliquables au commercial', async () => {
    const { fixture, http, element } = await creerPage(4, '1');
    http.expectOne('/api/v1/structures/1/contacts').flush([PAUL]);
    await fixture.whenStable();
    expect(element.querySelector('a[href="mailto:paul.martin@asmodee.example"]')).not.toBeNull();
    expect(element.querySelector('a[href="tel:06 12 34 56 78"]')).not.toBeNull();
  });

  it('ouvre un contact dans le formulaire du bas', async () => {
    const { fixture, http, element, page } = await creerPage(4, '1');
    http.expectOne('/api/v1/structures/1/contacts').flush([PAUL]);
    await fixture.whenStable();
    page['modifierContact'](PAUL);
    await fixture.whenStable();
    expect(element.querySelector('#formulaire-contact legend')?.textContent).toContain(
      'Modifier Paul Martin',
    );
  });

  it('est en lecture seule pour un membre : champs grisés, sans bouton ni contacts', async () => {
    const { element } = await creerPage(1, '1');
    const champs = element.querySelectorAll<HTMLInputElement>('form input');
    expect(champs.length).toBeGreaterThan(0);
    champs.forEach((c) => expect(c.disabled).toBe(true));
    expect(element.querySelector('button')).toBeNull();
    expect(element.textContent).not.toContain('Contacts');
  });

  it('montre les contacts au trésorier, sans bouton de modification', async () => {
    const { fixture, http, element } = await creerPage(1, '1', true);
    http.expectOne('/api/v1/structures/1/contacts').flush([PAUL]);
    await fixture.whenStable();
    expect(element.textContent).toContain('Paul Martin');
    expect(element.querySelector('button')).toBeNull();
  });
});
