import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { apiInterceptor } from '../../../core/interceptors/api.interceptor';
import { ChangerMotDePasse } from './changer-mot-de-passe';

const URL_API = '/api/v1/auth/moi/mot-de-passe';
const NOUVEAU = 'nouveau-mot-de-passe';

async function creer() {
  TestBed.configureTestingModule({
    imports: [ChangerMotDePasse],
    providers: [
      provideHttpClient(withInterceptors([apiInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  });
  const fixture = TestBed.createComponent(ChangerMotDePasse);
  await fixture.whenStable();
  const http = TestBed.inject(HttpTestingController);
  const naviguer = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const page = fixture.componentInstance;
  return { fixture, http, naviguer, page, element: fixture.nativeElement as HTMLElement };
}

describe('ChangerMotDePasse', () => {
  it('n’envoie rien si la confirmation est différente', async () => {
    const { fixture, http, page, element } = await creer();
    page['formulaire'].setValue({ actuel: 'ancien', nouveau: NOUVEAU, confirmation: 'autre' });
    page.enregistrer();
    await fixture.whenStable();
    http.expectNone(URL_API);
    expect(element.textContent).toContain('Saisissez le même nouveau mot de passe.');
  });

  it('refuse un nouveau mot de passe de moins de 12 caractères', async () => {
    const { fixture, http, page, element } = await creer();
    const court = 'a'.repeat(11);
    page['formulaire'].setValue({ actuel: 'ancien', nouveau: court, confirmation: court });
    page.enregistrer();
    await fixture.whenStable();
    http.expectNone(URL_API);
    expect(element.querySelector('#nouveau-erreur')?.textContent).toContain('12 caractères');
    page['formulaire'].controls.nouveau.setValue('a'.repeat(12));
    expect(page['formulaire'].controls.nouveau.valid).toBe(true);
  });

  it('refuse un nouveau mot de passe de plus de 72 octets', async () => {
    const { page } = await creer();
    page['formulaire'].controls.nouveau.setValue('é'.repeat(37));
    expect(page['formulaire'].controls.nouveau.hasError('tropLong')).toBe(true);
  });

  it('change le mot de passe, vide le formulaire et le confirme', async () => {
    const { fixture, http, page, element } = await creer();
    page['formulaire'].setValue({ actuel: 'ancien', nouveau: NOUVEAU, confirmation: NOUVEAU });
    page.enregistrer();
    const requete = http.expectOne({ method: 'PATCH', url: URL_API });
    expect(requete.request.body).toEqual({
      motDePasseActuel: 'ancien',
      nouveauMotDePasse: NOUVEAU,
    });
    requete.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(element.querySelector('[role="status"]')?.textContent).toContain('a été changé');
    expect(page['formulaire'].getRawValue()).toEqual({ actuel: '', nouveau: '', confirmation: '' });
  });

  it('signale un mot de passe actuel faux sans fermer la session', async () => {
    const { fixture, http, naviguer, page, element } = await creer();
    page['formulaire'].setValue({ actuel: 'faux', nouveau: NOUVEAU, confirmation: NOUVEAU });
    page.enregistrer();
    http
      .expectOne(URL_API)
      .flush({ code: 'IDENTIFIANTS_INVALIDES', message: '' }, { status: 401, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('actuel est incorrect');
    expect(naviguer).not.toHaveBeenCalled();
  });

  it('renvoie à la connexion si la session a expiré', async () => {
    const { http, naviguer, page } = await creer();
    page['formulaire'].setValue({ actuel: 'ancien', nouveau: NOUVEAU, confirmation: NOUVEAU });
    page.enregistrer();
    http
      .expectOne(URL_API)
      .flush({ code: 'JETON_EXPIRE', message: '' }, { status: 401, statusText: '' });
    expect(naviguer).toHaveBeenCalledWith(['/connexion'], expect.anything());
  });

  it('a un œil par champ, qui n’affiche que le sien', async () => {
    const { fixture, element } = await creer();
    const type = (id: string) => element.querySelector<HTMLInputElement>(`#${id}`)!.type;
    element.querySelector<HTMLButtonElement>('button[aria-controls="nouveau"]')!.click();
    await fixture.whenStable();
    expect(['actuel', 'nouveau', 'confirmation'].map(type)).toEqual([
      'password',
      'text',
      'password',
    ]);
  });
});
