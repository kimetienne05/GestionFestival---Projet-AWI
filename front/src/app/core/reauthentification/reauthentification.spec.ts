import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { apiInterceptor } from '../interceptors/api.interceptor';
import { Reauthentification } from './reauthentification';
import { reauthentificationInterceptor } from './reauthentification.interceptor';
import { ReauthentificationAnnulee, ReauthentificationService } from './reauthentification.service';

const CONFIRMATION = '/api/v1/auth/confirmation';
const refus = (code: string) =>
  [
    { code, message: '' },
    { status: 401, statusText: 'Unauthorized' },
  ] as const;

/** Une requête sensible refusée par l'API : la fenêtre s'ouvre. */
async function demarrer() {
  TestBed.configureTestingModule({
    imports: [Reauthentification],
    providers: [
      provideHttpClient(withInterceptors([apiInterceptor, reauthentificationInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  });
  const fixture = TestBed.createComponent(Reauthentification);
  const http = TestBed.inject(HttpTestingController);
  const naviguer = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const recu = vi.fn();
  const echec = vi.fn();
  TestBed.inject(HttpClient).get('/api/v1/utilisateurs').subscribe({ next: recu, error: echec });
  http.expectOne('/api/v1/utilisateurs').flush(...refus('REAUTHENTIFICATION_REQUISE'));
  await fixture.whenStable();
  const page = fixture.componentInstance;
  const saisir = (motDePasse: string) => {
    page['formulaire'].setValue({ motDePasse });
    page.confirmer();
  };
  const service = TestBed.inject(ReauthentificationService);
  const element = fixture.nativeElement as HTMLElement;
  return { fixture, http, naviguer, recu, echec, page, saisir, service, element };
}

describe('Ré-authentification (ADR-006)', () => {
  it('redemande le mot de passe, puis renvoie la requête refusée', async () => {
    const { http, naviguer, recu, saisir, service } = await demarrer();
    expect(service.demandee()).toBe(true);
    saisir('secret');
    const confirmation = http.expectOne(CONFIRMATION);
    expect(confirmation.request.body).toEqual({ motDePasse: 'secret' });
    confirmation.flush({ id: 1, login: 'admin', niveau: 5, tresorier: false });
    http.expectOne('/api/v1/utilisateurs').flush('liste');
    expect(recu).toHaveBeenCalledWith('liste');
    expect(service.demandee()).toBe(false);
    expect(naviguer).not.toHaveBeenCalled();
  });

  it('garde la fenêtre ouverte si le mot de passe est faux', async () => {
    const { fixture, http, naviguer, echec, saisir, service, element } = await demarrer();
    saisir('faux');
    http.expectOne(CONFIRMATION).flush(...refus('IDENTIFIANTS_INVALIDES'));
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('incorrect');
    expect(service.demandee()).toBe(true);
    expect(echec).not.toHaveBeenCalled();
    expect(naviguer).not.toHaveBeenCalled();
  });

  it('annuler abandonne l’opération sans fermer la session', async () => {
    const { http, naviguer, echec, page } = await demarrer();
    page.annuler();
    expect(echec).toHaveBeenCalledWith(expect.any(ReauthentificationAnnulee));
    http.expectNone('/api/v1/utilisateurs');
    expect(naviguer).not.toHaveBeenCalled();
  });

  it('renvoie à la connexion si la session a expiré entre-temps', async () => {
    const { http, naviguer, saisir, service } = await demarrer();
    saisir('secret');
    http.expectOne(CONFIRMATION).flush(...refus('JETON_EXPIRE'));
    expect(service.demandee()).toBe(false);
    expect(naviguer).toHaveBeenCalledWith(['/connexion'], expect.anything());
  });

  it('n’envoie rien sans mot de passe', async () => {
    const { fixture, http, saisir, service, element } = await demarrer();
    saisir('');
    await fixture.whenStable();
    http.expectNone(CONFIRMATION);
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Saisissez');
    expect(service.demandee()).toBe(true);
  });

  it('demande d’attendre après trop de tentatives', async () => {
    const { fixture, http, saisir, service, element } = await demarrer();
    saisir('faux');
    http.expectOne(CONFIRMATION).flush(null, { status: 429, statusText: '' });
    await fixture.whenStable();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Trop de tentatives');
    expect(service.demandee()).toBe(true);
  });

  it('renvoie toutes les requêtes en attente après une seule saisie', async () => {
    const { http, recu, saisir } = await demarrer();
    const autre = vi.fn();
    TestBed.inject(HttpClient).get('/api/v1/utilisateurs/2').subscribe(autre);
    http.expectOne('/api/v1/utilisateurs/2').flush(...refus('REAUTHENTIFICATION_REQUISE'));
    saisir('secret');
    http.expectOne(CONFIRMATION).flush({ id: 1, login: 'admin', niveau: 5, tresorier: false });
    http.expectOne('/api/v1/utilisateurs').flush('liste');
    http.expectOne('/api/v1/utilisateurs/2').flush('compte');
    expect(recu).toHaveBeenCalledWith('liste');
    expect(autre).toHaveBeenCalledWith('compte');
  });
});
