import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Connexion } from './connexion';

describe('Connexion', () => {
  let http: HttpTestingController;

  async function creer() {
    TestBed.configureTestingModule({
      imports: [Connexion],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Connexion);
    await fixture.whenStable();
    return fixture;
  }

  function remplir(element: HTMLElement, login: string, motDePasse: string) {
    const champs = element.querySelectorAll('input');
    champs[0]!.value = login;
    champs[0]!.dispatchEvent(new Event('input'));
    champs[1]!.value = motDePasse;
    champs[1]!.dispatchEvent(new Event('input'));
  }

  it('n’envoie rien et signale les champs vides', async () => {
    const fixture = await creer();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    http.expectNone('/api/v1/auth/connexion');
    expect(element.textContent).toContain('Saisissez votre identifiant.');
  });

  it('se connecte puis ouvre la liste des festivals', async () => {
    const fixture = await creer();
    const naviguer = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const element = fixture.nativeElement as HTMLElement;
    remplir(element, ' admin ', 'demo');
    element.querySelector('form')!.dispatchEvent(new Event('submit'));

    const requete = http.expectOne('/api/v1/auth/connexion');
    expect(requete.request.body).toEqual({ login: 'admin', motDePasse: 'demo' });
    requete.flush({ id: 1, login: 'admin', niveau: 5, tresorier: false });
    expect(naviguer).toHaveBeenCalledWith('/festivals');
  });

  it.each([
    [401, 'IDENTIFIANTS_INVALIDES', 'Identifiant ou mot de passe incorrect.'],
    [429, 'TROP_DE_TENTATIVES', 'Attendez une minute'],
  ])('affiche un message adapté à une erreur %i', async (statut, code, attendu) => {
    const fixture = await creer();
    const element = fixture.nativeElement as HTMLElement;
    remplir(element, 'admin', 'faux');
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    http
      .expectOne('/api/v1/auth/connexion')
      .flush({ code, message: '' }, { status: statut, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(attendu);
  });

  it('affiche le mot de passe avec l’œil, sans envoyer le formulaire', async () => {
    const fixture = await creer();
    const element = fixture.nativeElement as HTMLElement;
    remplir(element, 'admin', 'demo');
    element.querySelector<HTMLButtonElement>('app-oeil-mot-de-passe button')!.click();
    await fixture.whenStable();
    const champ = element.querySelector<HTMLInputElement>('#mot-de-passe')!;
    expect(champ.type).toBe('text');
    expect(champ.value).toBe('demo');
    http.expectNone('/api/v1/auth/connexion');
  });
});
