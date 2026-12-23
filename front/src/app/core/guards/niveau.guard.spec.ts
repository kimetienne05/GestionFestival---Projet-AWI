import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CanMatchFn, Route, Router, UrlSegment, UrlTree, provideRouter } from '@angular/router';
import { Niveau } from '../models/api.types';
import { NAVIGATION, accesGuard } from '../navigation/navigation';
import { SessionService } from '../services/session.service';
import { niveauGuard } from './niveau.guard';

/** Prépare la session : null pour le visiteur, sinon un compte de ce niveau. */
function session(niveau: Niveau | null, tresorier = false): void {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  TestBed.inject(SessionService).restaurer().subscribe();
  const requete = TestBed.inject(HttpTestingController).expectOne('/api/v1/auth/moi');
  if (niveau === null) requete.flush(null, { status: 401, statusText: 'Unauthorized' });
  else requete.flush({ id: 1, login: 'x', niveau, tresorier });
}

const segments = (chemin: string) => chemin.split('/').map((p) => new UrlSegment(p, {}));

/** Résultat d'une garde : true, ou l'URL de redirection. */
function resultat(garde: ReturnType<typeof niveauGuard>, chemin: string): true | string {
  const r = TestBed.runInInjectionContext(() =>
    garde({} as Route, segments(chemin), {} as Parameters<CanMatchFn>[2]),
  );
  return r === true ? true : TestBed.inject(Router).serializeUrl(r as UrlTree);
}

const structures = NAVIGATION.find((e) => e.chemin === '/structures')!;
const suivi = NAVIGATION.find((e) => e.chemin === '/suivi')!;

describe('gardes de route (annexe C du DAT)', () => {
  it('envoie le visiteur à la connexion, en gardant la page demandée', () => {
    session(null);
    expect(resultat(accesGuard(structures), 'structures')).toBe('/connexion?retour=%2Fstructures');
  });

  it('ouvre la liste des structures au membre', () => {
    session(1);
    expect(resultat(accesGuard(structures), 'structures')).toBe(true);
  });

  it('renvoie à l’accueil un membre qui ouvre la création d’une structure', () => {
    session(1);
    expect(resultat(niveauGuard(4), 'nouvelle')).toBe('/');
  });

  it('ouvre la création d’une structure au commercial', () => {
    session(4);
    expect(resultat(niveauGuard(4), 'nouvelle')).toBe(true);
  });

  it('ouvre le suivi des exposants au trésorier, pas au membre', () => {
    session(1, true);
    expect(resultat(accesGuard(suivi), 'suivi')).toBe(true);
    TestBed.resetTestingModule();
    session(1);
    expect(resultat(accesGuard(suivi), 'suivi')).toBe('/');
  });
});
