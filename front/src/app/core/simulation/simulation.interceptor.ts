import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Observable, delay, of, throwError } from 'rxjs';
import { Festival, Liste, Profil, ZoneTarifaire } from '../models/api.types';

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
    id: 3,
    nom: 'Festival du Jeu 2027',
    lieu: 'Montpellier, Corum',
    dateDebut: '2027-03-12',
    dateFin: '2027-03-14',
    creeLe: '2026-11-02T10:00:00Z',
    zones: [
      { id: 7, nom: 'Grand hall', capacite: 120, tablesRestantes: 64 },
      { id: 8, nom: 'Mezzanine', capacite: 40, tablesRestantes: 3 },
      { id: 9, nom: 'Espace enfants', capacite: 30, tablesRestantes: 18 },
    ],
  },
  {
    id: 2,
    nom: 'Nuit du Jeu d’automne 2026',
    lieu: 'Montpellier, Salle Pagézy',
    dateDebut: '2026-10-17',
    dateFin: '2026-10-17',
    creeLe: '2026-05-20T09:00:00Z',
    zones: [{ id: 5, nom: 'Salle principale', capacite: 50, tablesRestantes: 0 }],
  },
  {
    id: 1,
    nom: 'Festival du Jeu 2026',
    lieu: 'Montpellier, Corum',
    dateDebut: '2026-03-13',
    dateFin: '2026-03-15',
    creeLe: '2025-10-08T14:30:00Z',
    zones: [
      { id: 1, nom: 'Grand hall', capacite: 110, tablesRestantes: 0 },
      { id: 2, nom: 'Mezzanine', capacite: 40, tablesRestantes: 0 },
    ],
  },
];

/** Prix et réservations des zones (détail réservé aux comptes connectés). */
const DETAILS = new Map<number, { prixTable: string; prixM2: string; nbReservations: number }>();
for (const f of FESTIVALS) {
  for (const z of f.zones) {
    DETAILS.set(z.id, {
      prixTable: '120.00',
      prixM2: '26.67',
      nbReservations: z.capacite - z.tablesRestantes > 0 ? 1 : 0,
    });
  }
}

function prixM2Defaut(prixTable: string): string {
  return (Math.round(Math.round(Number(prixTable) * 100) / 4.5) / 100).toFixed(2);
}

let connecte: Profil | null = null;

function ok<T>(corps: T, statut = 200): Observable<HttpResponse<T>> {
  return of(new HttpResponse({ status: statut, body: corps })).pipe(delay(350));
}

function erreur(statut: number, code: string, message: string): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status: statut, error: { code, message } })).pipe(
    delay(350),
  ) as Observable<never>;
}

export const simulationInterceptor: HttpInterceptorFn = (requete) => {
  const { method, url } = requete;
  const corps = (requete.body ?? {}) as Record<string, unknown>;

  if (method === 'POST' && url === '/api/v1/auth/connexion') {
    const compte = COMPTES.find(
      (c) => c.login === corps['login'] && c.motDePasse === corps['motDePasse'],
    );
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

  if (method === 'POST' && url === '/api/v1/festivals') {
    if (connecte?.niveau !== 5) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
    if (FESTIVALS.some((f) => f.nom === corps['nom'])) {
      return erreur(
        409,
        'NOM_DEJA_UTILISE',
        `Un festival s'appelle déjà « ${String(corps['nom'])} »`,
      );
    }
    const source = FESTIVALS.find((f) => f.id === corps['copieDe']);
    const zones = source
      ? source.zones.map((z) => ({ nom: z.nom, capacite: z.capacite }))
      : ((corps['zones'] ?? []) as { nom: string; capacite: number }[]);
    const id = Math.max(...FESTIVALS.map((f) => f.id)) + 1;
    const festival: Festival = {
      id,
      nom: String(corps['nom']),
      lieu: String(corps['lieu']),
      dateDebut: String(corps['dateDebut']),
      dateFin: String(corps['dateFin']),
      creeLe: new Date().toISOString(),
      zones: zones.map((z, i) => ({
        id: id * 100 + i,
        nom: z.nom,
        capacite: z.capacite,
        tablesRestantes: z.capacite,
      })),
    };
    FESTIVALS.unshift(festival);
    const saisies = (corps['zones'] ?? []) as { prixTable?: string; prixM2?: string }[];
    festival.zones.forEach((z, i) => {
      const prixTable = saisies[i]?.prixTable ?? '120.00';
      DETAILS.set(z.id, {
        prixTable,
        prixM2: saisies[i]?.prixM2 ?? prixM2Defaut(prixTable),
        nbReservations: 0,
      });
    });
    return ok(festival, 201);
  }
  const routeZones = /^\/api\/v1\/festivals\/(\d+)\/zones-tarifaires(?:\/(\d+))?$/.exec(url);
  if (routeZones) {
    const festival = FESTIVALS.find((f) => f.id === Number(routeZones[1]));
    if (!festival) return erreur(404, 'INTROUVABLE', 'Festival introuvable');
    const zoneId = routeZones[2] ? Number(routeZones[2]) : null;

    if (method === 'GET' && zoneId === null) {
      if (!connecte) return ok(festival.zones);
      const zones: ZoneTarifaire[] = festival.zones.map((z) => ({
        ...z,
        prixTable: '120.00',
        prixM2: '26.67',
        nbReservations: 0,
        remisePrecommandePct: 0,
        dateLimiteRemise: null,
        ...DETAILS.get(z.id),
      }));
      return ok(zones);
    }
    if (connecte?.niveau !== 5) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');

    if (method === 'POST' && zoneId === null) {
      if (festival.zones.some((z) => z.nom === corps['nom'])) {
        return erreur(
          409,
          'NOM_DEJA_UTILISE',
          `Une zone tarifaire s'appelle déjà « ${String(corps['nom'])} »`,
        );
      }
      const id = Math.max(0, ...FESTIVALS.flatMap((f) => f.zones.map((z) => z.id))) + 1;
      const prixTable = String(corps['prixTable']);
      const prixM2 = corps['prixM2'] ? String(corps['prixM2']) : prixM2Defaut(prixTable);
      const capacite = Number(corps['capacite']);
      festival.zones.push({ id, nom: String(corps['nom']), capacite, tablesRestantes: capacite });
      DETAILS.set(id, { prixTable, prixM2, nbReservations: 0 });
      const zone: ZoneTarifaire = {
        id,
        nom: String(corps['nom']),
        capacite,
        tablesRestantes: capacite,
        prixTable,
        prixM2,
        remisePrecommandePct: 0,
        dateLimiteRemise: null,
        nbReservations: 0,
      };
      return ok(zone, 201);
    }
    if (method === 'DELETE' && zoneId !== null) {
      const rang = festival.zones.findIndex((z) => z.id === zoneId);
      if (rang < 0) return erreur(404, 'INTROUVABLE', 'Zone tarifaire introuvable');
      if ((DETAILS.get(zoneId)?.nbReservations ?? 0) > 0) {
        return erreur(409, 'ZONE_RESERVEE', 'Des réservations ont des tables dans cette zone');
      }
      if (festival.zones.length <= 1)
        return erreur(409, 'DERNIERE_ZONE', 'Un festival a au moins une zone tarifaire');
      festival.zones.splice(rang, 1);
      return ok(null, 204);
    }
  }
  return erreur(404, 'INTROUVABLE', 'Route inconnue (API simulée)');
};
