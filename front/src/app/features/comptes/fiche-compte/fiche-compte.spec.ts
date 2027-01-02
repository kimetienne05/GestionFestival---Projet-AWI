import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Compte } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { FicheCompte } from './fiche-compte';

const URL = '/api/v1/utilisateurs';
const ADMIN: Compte = { id: 1, login: 'admin', niveau: 5, estTresorier: false, actif: true };
const PAUL: Compte = { id: 2, login: 'paul', niveau: 1, estTresorier: true, actif: true };

/** Page ouverte par l'administrateur n° 1 ; sans compte : création. */
async function ouvrir(compte?: Compte) {
  TestBed.configureTestingModule({
    imports: [FicheCompte],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'admin', niveau: 5, tresorier: false });
  const naviguer = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(FicheCompte);
  if (compte) {
    fixture.componentRef.setInput('id', String(compte.id));
    TestBed.tick();
    http.expectOne(`${URL}/${compte.id}`).flush(compte);
  }
  await fixture.whenStable();
  const page = fixture.componentInstance;
  const element = fixture.nativeElement as HTMLElement;
  return { fixture, http, naviguer, page, element };
}

describe('FicheCompte', () => {
  afterEach(() => vi.restoreAllMocks());

  it('crée un compte avec son niveau et l’indicateur trésorier', async () => {
    const { http, naviguer, page } = await ouvrir();
    page['formulaire'].setValue({
      login: ' lea ',
      motDePasse: 'secret-de-lea',
      niveau: 4,
      estTresorier: true,
    });
    page.enregistrer();
    const requete = http.expectOne({ method: 'POST', url: URL });
    expect(requete.request.body).toEqual({
      login: 'lea',
      motDePasse: 'secret-de-lea',
      niveau: 4,
      estTresorier: true,
    });
    requete.flush({ id: 3, login: 'lea', niveau: 4, estTresorier: true, actif: true });
    expect(naviguer).toHaveBeenCalledWith(['/comptes']);
  });

  it('n’envoie rien sans login ni mot de passe', async () => {
    const { fixture, http, page, element } = await ouvrir();
    page.enregistrer();
    await fixture.whenStable();
    http.expectNone(URL);
    expect(element.querySelectorAll('.message-champ')).toHaveLength(2);
  });

  it('refuse un mot de passe de moins de 12 caractères', async () => {
    const { fixture, http, page, element } = await ouvrir();
    page['formulaire'].patchValue({ login: 'lea', motDePasse: 'a'.repeat(11) });
    page.enregistrer();
    await fixture.whenStable();
    http.expectNone(URL);
    expect(element.querySelector('#mot-de-passe-erreur')?.textContent).toContain('12 caractères');
    page['formulaire'].patchValue({ motDePasse: 'a'.repeat(12) });
    expect(page['formulaire'].valid).toBe(true);
  });

  it('modifie un compte, sans champ mot de passe', async () => {
    const { fixture, http, page, element } = await ouvrir(PAUL);
    expect(element.querySelector('#mot-de-passe')).toBeNull();
    page['formulaire'].patchValue({ niveau: 3 });
    page.enregistrer();
    const requete = http.expectOne({ method: 'PUT', url: `${URL}/2` });
    expect(requete.request.body).toEqual({ login: 'paul', niveau: 3, estTresorier: true });
    requete.flush({ ...PAUL, niveau: 3 });
    await fixture.whenStable();
    expect(element.querySelector('[role="status"]')?.textContent).toContain('enregistrées');
  });

  it('explique pourquoi le dernier administrateur ne peut pas être rétrogradé', async () => {
    const { fixture, http, naviguer, page, element } = await ouvrir(ADMIN);
    page['formulaire'].patchValue({ niveau: 1 });
    page.enregistrer();
    http
      .expectOne(`${URL}/1`)
      .flush({ code: 'DERNIER_ADMINISTRATEUR', message: '' }, { status: 409, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'dernier administrateur actif',
    );
    expect(naviguer).not.toHaveBeenCalled();
  });

  it('demande de se reconnecter après avoir modifié son propre compte', async () => {
    const { http, naviguer, page } = await ouvrir(ADMIN);
    page['formulaire'].patchValue({ login: 'admin2' });
    page.enregistrer();
    http.expectOne(`${URL}/1`).flush({ ...ADMIN, login: 'admin2' });
    http.expectOne('/api/v1/auth/deconnexion').flush(null);
    expect(naviguer).toHaveBeenCalledWith(['/connexion']);
  });

  it('désactive un compte après confirmation', async () => {
    const { fixture, http, page, element } = await ouvrir(PAUL);
    const confirmer = vi.spyOn(window, 'confirm').mockReturnValue(false);
    page.desactiver();
    http.expectNone(`${URL}/2/desactivation`);

    confirmer.mockReturnValue(true);
    page.desactiver();
    http
      .expectOne({ method: 'PATCH', url: `${URL}/2/desactivation` })
      .flush({ ...PAUL, actif: false });
    await fixture.whenStable();
    expect(element.textContent).toContain('Le compte est désactivé.');
    expect(element.textContent).not.toContain('Désactiver le compte');
  });

  it('réactive un compte désactivé', async () => {
    const { fixture, http, element } = await ouvrir({ ...PAUL, actif: false });
    expect(element.textContent).not.toContain('Désactiver le compte');
    const bouton = [...element.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Réactiver',
    );
    bouton!.click();
    http.expectOne({ method: 'PATCH', url: `${URL}/2/activation` }).flush(PAUL);
    await fixture.whenStable();
    expect(element.textContent).toContain('Le compte est réactivé.');
    expect(element.textContent).not.toContain('Réactiver le compte');
    expect(element.textContent).toContain('Désactiver le compte');
  });

  it('ne propose pas de désactiver son propre compte', async () => {
    const { element } = await ouvrir(ADMIN);
    expect(element.textContent).not.toContain('Désactiver le compte');
  });

  it('garde la saisie et explique qu’un login est déjà utilisé', async () => {
    const { fixture, http, naviguer, page, element } = await ouvrir();
    page['formulaire'].patchValue({ login: 'paul', motDePasse: 'secret-de-paul' });
    page.enregistrer();
    http
      .expectOne({ method: 'POST', url: URL })
      .flush({ code: 'LOGIN_DEJA_UTILISE', message: '' }, { status: 409, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('déjà utilisé');
    expect(page['formulaire'].getRawValue().login).toBe('paul');
    expect(naviguer).not.toHaveBeenCalled();
  });

  it('compte les octets du mot de passe, pas les caractères (72 au plus)', async () => {
    const { page } = await ouvrir();
    const motDePasse = page['formulaire'].controls.motDePasse;
    motDePasse.setValue('a'.repeat(72));
    expect(motDePasse.valid).toBe(true);
    // « é » prend 2 octets : 37 caractères font 74 octets.
    motDePasse.setValue('é'.repeat(37));
    expect(motDePasse.valid).toBe(false);
  });

  it('n’affiche pas de formulaire pour un compte qui n’existe pas', async () => {
    const { fixture, http, element } = await ouvrir();
    fixture.componentRef.setInput('id', '99');
    TestBed.tick();
    http.expectOne(`${URL}/99`).flush(null, { status: 404, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('n’existe pas');
    expect(element.querySelector('form')).toBeNull();
  });

  it('laisse le compte désactivé si la réactivation est refusée', async () => {
    const { fixture, http, page, element } = await ouvrir({ ...PAUL, actif: false });
    page.reactiver();
    http.expectOne(`${URL}/2/activation`).flush(null, { status: 500, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('a échoué');
    expect(element.textContent).toContain('Réactiver le compte');
    expect(element.textContent).not.toContain('Le compte est réactivé.');
  });
});
