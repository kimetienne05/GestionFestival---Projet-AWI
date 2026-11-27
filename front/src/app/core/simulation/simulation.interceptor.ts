import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Observable, delay, of, throwError } from 'rxjs';
import { Festival, Liste, Profil } from '../models/api.types';

/**
 * API SIMULÉE, pour travailler sur le front sans le back-end :
 *   ng serve --configuration simulation
 * Reproduit les réponses du back (codes HTTP, format des erreurs) pour l'authentification
 * et la liste des festivals. Jamais incluse dans la configuration normale.
 * Comptes : admin, claire.commerciale, paul.tresorier ; mot de passe : demo.
 */

const COMPTES: (Profil & { motDePasse: string })[] = [
  { id: 1, login: 'admin', motDePasse: 'demo', niveau: 5, tresorier: false },
  { id: 2, login: 'claire.commerciale', motDePasse: 'demo', niveau: 4, tresorier: false },
  { id: 3, login: 'paul.tresorier', motDePasse: 'demo', niveau: 1, tresorier: true },
];

const FESTIVALS: Festival[] = [
  {
    id: 3, nom: 'Festival du Jeu 2027', lieu: 'Montpellier, Corum',
    dateDebut: '2027-03-12', dateFin: '2027-03-14', creeLe: '2026-11-02T10:00:00Z',
    zones: [
      { id: 7, nom: 'Grand hall', capacite: 120, tablesRestantes: 64 },
      { id: 8, nom: 'Mezzanine', capacite: 40, tablesRestantes: 3 },
      { id: 9, nom: 'Espace enfants', capacite: 30, tablesRestantes: 18 },
    ],
  },
  {
    id: 2, nom: 'Nuit du Jeu d’automne 2026', lieu: 'Montpellier, Salle Pagézy',
    dateDebut: '2026-10-17', dateFin: '2026-10-17', creeLe: '2026-05-20T09:00:00Z',
    zones: [{ id: 5, nom: 'Salle principale', capacite: 50, tablesRestantes: 0 }],
  },
  {
    id: 1, nom: 'Festival du Jeu 2026', lieu: 'Montpellier, Corum',
    dateDebut: '2026-03-13', dateFin: '2026-03-15', creeLe: '2025-10-08T14:30:00Z',
    zones: [
      { id: 1, nom: 'Grand hall', capacite: 110, tablesRestantes: 0 },
      { id: 2, nom: 'Mezzanine', capacite: 40, tablesRestantes: 0 },
    ],
  },
];

let connecte: Profil | null = null;

function ok<T>(corps: T, statut = 200): Observable<HttpResponse<T>> {
  return of(new HttpResponse({ status: statut, body: corps })).pipe(delay(350));
}

function erreur(statut: number, code: string, message: string): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status: statut, error: { code, message } })).pipe(delay(350)) as Observable<never>;
}

export const simulationInterceptor: HttpInterceptorFn = (requete) => {
  const { method, url } = requete;
  const corps = (requete.body ?? {}) as Record<string, unknown>;

  if (method === 'POST' && url === '/api/v1/auth/connexion') {
    const compte = COMPTES.find((c) => c.login === corps['login'] && c.motDePasse === corps['motDePasse']);
    if (!compte) return erreur(401, 'IDENTIFIANTS_INVALIDES', 'Login ou mot de passe incorrect');
    const { motDePasse: _m, ...profil } = compte;
    connecte = profil;
    return ok(profil);
  }
  if (method === 'GET' && url === '/api/v1/auth/moi') {
    return connecte ? ok(connecte) : erreur(401, 'NON_AUTHENTIFIE', 'Authentification requise');
  }
  if (method === 'POST' && url === '/api/v1/auth/deconnexion') {
    connecte = null;
    return ok(null, 204);
  }
  if (method === 'GET' && url === '/api/v1/festivals') {
    const liste: Liste<Festival> = { elements: FESTIVALS, total: FESTIVALS.length };
    return ok(liste);
  }
  return erreur(404, 'INTROUVABLE', 'Route inconnue (API simulée)');
};
