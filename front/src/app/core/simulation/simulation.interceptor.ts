import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpParams,
  HttpResponse,
} from '@angular/common/http';
import { Observable, delay, of, throwError } from 'rxjs';
import {
  Compte,
  Contact,
  Festival,
  FestivalDetaille,
  Liste,
  Niveau,
  Profil,
  Structure,
  ZonePlan,
  ZoneTarifaire,
} from '../models/api.types';

/**
 * API SIMULÉE, pour travailler sur le front sans le back-end :
 *   ng serve --configuration simulation
 * Reproduit les réponses du back (codes HTTP, format des erreurs) pour l'authentification
 * et les festivals. Jamais incluse dans la configuration normale.
 * Comptes : admin, claire.commerciale, paul.tresorier, marie.membre ; mot de passe : demo.
 */

const COMPTES: (Profil & { motDePasse: string; inactif?: boolean })[] = [
  { id: 1, login: 'admin', motDePasse: 'demo', niveau: 5, tresorier: false },
  { id: 2, login: 'claire.commerciale', motDePasse: 'demo', niveau: 4, tresorier: false },
  { id: 3, login: 'paul.tresorier', motDePasse: 'demo', niveau: 1, tresorier: true },
  { id: 4, login: 'marie.membre', motDePasse: 'demo', niveau: 1, tresorier: false },
  {
    id: 5,
    login: 'ancien.benevole',
    motDePasse: 'demo',
    niveau: 2,
    tresorier: false,
    inactif: true,
  },
];

/** Compte sans son mot de passe, comme GET /utilisateurs. */
function versCompte(c: (typeof COMPTES)[number]): Compte {
  return {
    id: c.id,
    login: c.login,
    niveau: c.niveau,
    estTresorier: c.tresorier,
    actif: !c.inactif,
  };
}

/** Structure simulée : champs absents à null, aucun rôle par défaut. */
function structure(id: number, nom: string, champs: Partial<Structure>): Structure {
  return {
    id,
    nom,
    email: null,
    telephone: null,
    adresse: null,
    ville: null,
    pays: null,
    logoUrl: null,
    estEditeur: false,
    estDistributeur: false,
    estExposant: false,
    estAssociation: false,
    clientDouteux: false,
    ...champs,
  };
}

const STRUCTURES: Structure[] = [
  structure(1, 'Asmodee', {
    email: 'salons@asmodee.example',
    telephone: '01 34 52 19 70',
    adresse: '18 rue Jacqueline Auriol',
    ville: 'Guyancourt',
    pays: 'France',
    estEditeur: true,
    estDistributeur: true,
    estExposant: true,
  }),
  structure(2, 'Repos Production', {
    email: 'contact@rprod.example',
    ville: 'Bruxelles',
    pays: 'Belgique',
    estEditeur: true,
  }),
  structure(3, 'Blackrock Games', {
    ville: 'Bordeaux',
    pays: 'France',
    estDistributeur: true,
    estExposant: true,
  }),
  structure(4, 'Ludothèque de l’Écusson', {
    email: 'ludo@ecusson.example',
    telephone: '04 67 00 00 00',
    ville: 'Montpellier',
    pays: 'France',
    estExposant: true,
    clientDouteux: true,
  }),
  structure(5, 'Festival du Jeu (association)', {
    ville: 'Montpellier',
    pays: 'France',
    estAssociation: true,
  }),
  structure(6, 'Iello', { ville: 'Heillecourt', pays: 'France', estEditeur: true }),
];

const CONTACTS: Contact[] = [
  {
    id: 1,
    structureId: 1,
    prenom: 'Paul',
    nom: 'Martin',
    fonction: 'Responsable des salons',
    email: 'paul.martin@asmodee.example',
    telMobile: '06 12 34 56 78',
    telFixe: '01 34 52 19 71',
  },
  {
    id: 2,
    structureId: 1,
    prenom: 'Léa',
    nom: 'Dubois',
    fonction: 'Comptabilité',
    email: 'lea.dubois@asmodee.example',
    telMobile: null,
    telFixe: '01 34 52 19 72',
  },
  {
    id: 3,
    structureId: 1,
    prenom: 'Karim',
    nom: 'Benali',
    fonction: 'Animation',
    email: null,
    telMobile: '07 98 76 54 32',
    telFixe: null,
  },
];

/** Champs d'une structure saisis par le commercial. */
function saisieStructure(corps: Record<string, unknown>): Omit<Structure, 'id'> {
  const texte = (cle: string) => (corps[cle] as string | null | undefined) ?? null;
  return {
    nom: String(corps['nom'] ?? '').trim(),
    email: texte('email'),
    telephone: texte('telephone'),
    adresse: texte('adresse'),
    ville: texte('ville'),
    pays: texte('pays'),
    logoUrl: texte('logoUrl'),
    estEditeur: corps['estEditeur'] === true,
    estDistributeur: corps['estDistributeur'] === true,
    estExposant: corps['estExposant'] === true,
    estAssociation: false,
    clientDouteux: false,
  };
}

/** Champs d'un contact saisis par le commercial. */
function saisieContact(corps: Record<string, unknown>): Omit<Contact, 'id' | 'structureId'> {
  const texte = (cle: string) => (corps[cle] as string | null | undefined) ?? null;
  return {
    nom: String(corps['nom'] ?? '').trim(),
    prenom: texte('prenom'),
    fonction: texte('fonction'),
    email: texte('email'),
    telMobile: texte('telMobile'),
    telFixe: texte('telFixe'),
  };
}

const FESTIVALS: Festival[] = [
  {
    id: 3,
    nom: 'Festival du Jeu 2027',
    lieu: 'Montpellier, Corum',
    dateDebut: '2027-03-12',
    dateFin: '2027-03-14',
    creeLe: '2026-11-02T10:00:00Z',
    estArchive: false,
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
    estArchive: false,
    zones: [{ id: 5, nom: 'Salle principale', capacite: 50, tablesRestantes: 0 }],
  },
  {
    id: 1,
    nom: 'Festival du Jeu 2026',
    lieu: 'Montpellier, Corum',
    dateDebut: '2026-03-13',
    dateFin: '2026-03-15',
    creeLe: '2025-10-08T14:30:00Z',
    estArchive: true, // festival passé, archivé : montre l'étiquette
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

/** Zones du plan par festival ; des jeux sont placés dans la première (suppression refusée). */
const ZONES_PLAN = new Map<number, ZonePlan[]>([
  [
    3,
    [
      { id: 1, nom: 'Hall A', nbTables: 60, zoneTarifaireId: 7 },
      { id: 2, nom: 'Hall B', nbTables: 60, zoneTarifaireId: 7 },
      { id: 3, nom: 'Mezzanine', nbTables: 40, zoneTarifaireId: 8 },
      { id: 4, nom: 'Coin des petits', nbTables: 30, zoneTarifaireId: 9 },
    ],
  ],
]);
const ZONE_PLAN_OCCUPEE = 1;

/** Paramètres des festivals (détail réservé aux comptes connectés). */
const PARAMETRES_PAR_DEFAUT = {
  surfaceTotaleM2: 3000,
  tailleTableM2: 4,
  prixRepas: '12.00' as string | null,
};
const PARAMETRES = new Map<number, typeof PARAMETRES_PAR_DEFAUT>([
  [3, { surfaceTotaleM2: 3500, tailleTableM2: 4, prixRepas: '13.50' }],
  [2, { surfaceTotaleM2: 400, tailleTableM2: 4, prixRepas: '10.00' }],
]);

function prixM2Defaut(prixTable: string): string {
  return (Math.round(Math.round(Number(prixTable) * 100) / 4.5) / 100).toFixed(2);
}

let connecte: Profil | null = null;

/** Dernière saisie du mot de passe : la gestion des comptes exige moins de 15 min (ADR-006). */
let authentifieLe = 0;
const DUREE_AUTHENTIFICATION_RECENTE_MS = 15 * 60 * 1000;

function ok<T>(corps: T, statut = 200): Observable<HttpResponse<T>> {
  return of(new HttpResponse({ status: statut, body: corps })).pipe(delay(350));
}

function erreur(statut: number, code: string, message: string): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status: statut, error: { code, message } })).pipe(
    delay(350),
  ) as Observable<never>;
}

/** Texte comparable : minuscules, sans accents. */
function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('fr')
    .trim();
}

/** Entier entre 1 et max dans la chaîne de requête, comme lirePagination côté API ; absent : défaut. */
function entierEntre(valeur: string | null, defaut: number, max: number): number | null {
  if (valeur === null) return defaut;
  const n = /^\d+$/.test(valeur) ? Number(valeur) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

/** Comme l'API : « client douteux » n'est envoyé qu'au commercial, à l'administrateur et au trésorier. */
function pourLecteur(structure: Structure): Structure {
  if (connecte && (connecte.niveau >= 4 || connecte.tresorier)) return structure;
  const { clientDouteux: _masque, ...visible } = structure;
  return visible;
}

/**
 * GET /api/v1/structures : pagine, trie et filtre comme l'API (DAT, section 4.3),
 * avec les mêmes refus (taille au-delà de 100 : 400).
 */
function listeStructures(params: HttpParams): Observable<HttpResponse<Liste<Structure>>> {
  const page = entierEntre(params.get('page'), 1, 100_000);
  const taille = entierEntre(params.get('taille'), 25, 100);
  if (page === null || taille === null) {
    return erreur(400, 'DONNEES_INVALIDES', 'Les paramètres « page » et « taille » sont invalides');
  }
  const tri = params.get('tri') ?? 'nom';
  const ordre = params.get('ordre') ?? 'asc';
  const role = params.get('role');
  if (
    (tri !== 'nom' && tri !== 'ville') ||
    (ordre !== 'asc' && ordre !== 'desc') ||
    (role !== null && !['editeur', 'distributeur', 'exposant'].includes(role))
  ) {
    return erreur(400, 'DONNEES_INVALIDES', 'Tri, ordre ou rôle invalide');
  }
  const texte = normaliser(params.get('recherche') ?? '');
  const sens = ordre === 'asc' ? 1 : -1;
  const retenues = STRUCTURES.filter(
    (s) =>
      (role === null ||
        (role === 'editeur' && s.estEditeur) ||
        (role === 'distributeur' && s.estDistributeur) ||
        (role === 'exposant' && s.estExposant)) &&
      (texte === '' ||
        normaliser(`${s.nom} ${s.ville ?? ''} ${s.pays ?? ''} ${s.email ?? ''}`).includes(texte)),
  ).sort((a, b) => {
    // Comme ORDER BY ... NULLS LAST : les structures sans ville restent à la fin.
    const va = a[tri] ?? '';
    const vb = b[tri] ?? '';
    if (va === '' || vb === '') return va === vb ? 0 : va === '' ? 1 : -1;
    return sens * va.localeCompare(vb, 'fr', { sensitivity: 'base' });
  });
  const debut = (page - 1) * taille;
  return ok({
    elements: retenues.slice(debut, debut + taille).map(pourLecteur),
    total: retenues.length,
  });
}

export const simulationInterceptor: HttpInterceptorFn = (requete) => {
  const { method, url } = requete;
  const corps = (requete.body ?? {}) as Record<string, unknown>;

  if (method === 'POST' && url === '/api/v1/auth/connexion') {
    const compte = COMPTES.find(
      (c) => !c.inactif && c.login === corps['login'] && c.motDePasse === corps['motDePasse'],
    );
    if (!compte) return erreur(401, 'IDENTIFIANTS_INVALIDES', 'Login ou mot de passe incorrect');
    const { motDePasse: _m, inactif: _i, ...profil } = compte;
    connecte = profil;
    authentifieLe = Date.now();
    return ok(profil);
  }
  if (method === 'GET' && url === '/api/v1/auth/moi') {
    return connecte ? ok(connecte) : erreur(401, 'NON_AUTHENTIFIE', 'Authentification requise');
  }
  if (method === 'PATCH' && url === '/api/v1/auth/moi/mot-de-passe') {
    const compte = COMPTES.find((c) => c.id === connecte?.id);
    if (!compte) return erreur(401, 'NON_AUTHENTIFIE', 'Authentification requise');
    if (compte.motDePasse !== corps['motDePasseActuel'])
      return erreur(401, 'IDENTIFIANTS_INVALIDES', 'Mot de passe actuel incorrect');
    compte.motDePasse = String(corps['nouveauMotDePasse']);
    return ok(null, 204);
  }
  if (method === 'POST' && url === '/api/v1/auth/deconnexion') {
    connecte = null;
    return ok(null, 204);
  }
  if (method === 'GET' && url === '/api/v1/festivals') {
    // Comme l'API : le visiteur ne voit pas les festivals archivés.
    const visibles = FESTIVALS.filter((f) => connecte || !f.estArchive);
    const liste: Liste<Festival> = { elements: visibles, total: visibles.length };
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
      estArchive: false,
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
  const routeFestival = /^\/api\/v1\/festivals\/(\d+)$/.exec(url);
  if (routeFestival) {
    const festival = FESTIVALS.find((f) => f.id === Number(routeFestival[1]));
    if (!festival || (festival.estArchive && !connecte))
      return erreur(404, 'INTROUVABLE', 'Festival introuvable');
    const parametres = PARAMETRES.get(festival.id) ?? PARAMETRES_PAR_DEFAUT;
    if (method === 'GET') return ok(connecte ? { ...festival, ...parametres } : festival);
    if (method === 'PUT') {
      if (connecte?.niveau !== 5) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
      if (FESTIVALS.some((f) => f.id !== festival.id && f.nom === corps['nom'])) {
        return erreur(
          409,
          'NOM_DEJA_UTILISE',
          `Un festival s'appelle déjà « ${String(corps['nom'])} »`,
        );
      }
      const tablesReservees = festival.zones.reduce(
        (n, z) => n + z.capacite - z.tablesRestantes,
        0,
      );
      if (tablesReservees > 0) {
        if (Number(corps['tailleTableM2']) !== parametres.tailleTableM2) {
          return erreur(
            409,
            'TAILLE_TABLE_VERROUILLEE',
            'Des réservations ont déjà des tables : la taille d’une table ne peut plus changer',
          );
        }
        const minimum = Math.ceil(tablesReservees * parametres.tailleTableM2);
        if (Number(corps['surfaceTotaleM2']) < minimum) {
          return erreur(
            409,
            'SURFACE_INSUFFISANTE',
            `Les réservations occupent déjà ${minimum} m² : la surface ne peut pas être plus petite`,
          );
        }
      }
      Object.assign(festival, {
        nom: String(corps['nom']),
        lieu: String(corps['lieu']),
        dateDebut: String(corps['dateDebut']),
        dateFin: String(corps['dateFin']),
      });
      const modifies = {
        surfaceTotaleM2: Number(corps['surfaceTotaleM2']),
        tailleTableM2: Number(corps['tailleTableM2']),
        prixRepas: (corps['prixRepas'] as string | null) ?? null,
      };
      PARAMETRES.set(festival.id, modifies);
      const detail: FestivalDetaille = { ...festival, ...modifies };
      return ok(detail);
    }
    if (method === 'DELETE') {
      if (connecte?.niveau !== 5) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
      if (festival.zones.some((z) => (DETAILS.get(z.id)?.nbReservations ?? 0) > 0)) {
        return erreur(
          409,
          'FESTIVAL_RESERVE',
          'Ce festival a des dossiers de réservation : il ne peut pas être supprimé',
        );
      }
      FESTIVALS.splice(FESTIVALS.indexOf(festival), 1);
      return ok(null, 204);
    }
  }

  const routeArchivage = /^\/api\/v1\/festivals\/(\d+)\/archivage$/.exec(url);
  if (routeArchivage && method === 'PATCH') {
    const festival = FESTIVALS.find((f) => f.id === Number(routeArchivage[1]));
    if (!festival) return erreur(404, 'INTROUVABLE', 'Festival introuvable');
    if (connecte?.niveau !== 5) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
    if (typeof corps['estArchive'] !== 'boolean') {
      return erreur(400, 'DONNEES_INVALIDES', '« estArchive » doit valoir true ou false');
    }
    festival.estArchive = corps['estArchive'];
    const detail: FestivalDetaille = {
      ...festival,
      ...(PARAMETRES.get(festival.id) ?? PARAMETRES_PAR_DEFAUT),
    };
    return ok(detail);
  }

  const routePlan = /^\/api\/v1\/festivals\/(\d+)\/zones-plan(?:\/(\d+))?$/.exec(url);
  if (routePlan) {
    const festival = FESTIVALS.find((f) => f.id === Number(routePlan[1]));
    if (!festival) return erreur(404, 'INTROUVABLE', 'Festival introuvable');
    const zones = ZONES_PLAN.get(festival.id) ?? [];
    const zoneId = routePlan[2] ? Number(routePlan[2]) : null;
    if (method === 'GET' && zoneId === null) return ok([...zones]);
    if (!connecte) return erreur(401, 'NON_AUTHENTIFIE', 'Authentification requise');
    if (connecte.niveau !== 5) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
    if (zoneId !== null && !zones.some((z) => z.id === zoneId)) {
      return erreur(404, 'INTROUVABLE', 'Zone du plan introuvable');
    }
    if (method === 'DELETE' && zoneId !== null) {
      if (zoneId === ZONE_PLAN_OCCUPEE) {
        return erreur(409, 'ZONE_OCCUPEE', 'Des jeux sont placés dans cette zone du plan');
      }
      ZONES_PLAN.set(
        festival.id,
        zones.filter((z) => z.id !== zoneId),
      );
      return ok(null, 204);
    }
    if ((method === 'POST' && zoneId === null) || (method === 'PUT' && zoneId !== null)) {
      const saisie = {
        nom: String(corps['nom']),
        nbTables: Number(corps['nbTables']),
        zoneTarifaireId: Number(corps['zoneTarifaireId']),
      };
      if (!festival.zones.some((z) => z.id === saisie.zoneTarifaireId)) {
        return erreur(400, 'DONNEES_INVALIDES', 'La zone tarifaire doit être celle du festival');
      }
      if (zones.some((z) => z.id !== zoneId && z.nom === saisie.nom)) {
        return erreur(409, 'NOM_DEJA_UTILISE', `Une zone du plan s'appelle déjà « ${saisie.nom} »`);
      }
      const id = zoneId ?? Math.max(0, ...[...ZONES_PLAN.values()].flat().map((z) => z.id)) + 1;
      const zone: ZonePlan = { id, ...saisie };
      ZONES_PLAN.set(
        festival.id,
        zoneId === null ? [...zones, zone] : zones.map((z) => (z.id === zoneId ? zone : z)),
      );
      return ok(zone, zoneId === null ? 201 : 200);
    }
  }

  const routeZones = /^\/api\/v1\/festivals\/(\d+)\/zones-tarifaires(?:\/(\d+))?$/.exec(url);
  if (routeZones) {
    const festival = FESTIVALS.find((f) => f.id === Number(routeZones[1]));
    if (!festival || (festival.estArchive && !connecte))
      return erreur(404, 'INTROUVABLE', 'Festival introuvable');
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
    if (method === 'PUT' && zoneId !== null) {
      const zone = festival.zones.find((z) => z.id === zoneId);
      if (!zone) return erreur(404, 'INTROUVABLE', 'Zone tarifaire introuvable');
      if (festival.zones.some((z) => z.id !== zoneId && z.nom === corps['nom'])) {
        return erreur(
          409,
          'NOM_DEJA_UTILISE',
          `Une zone tarifaire s'appelle déjà « ${String(corps['nom'])} »`,
        );
      }
      const prises = zone.capacite - zone.tablesRestantes;
      const capacite = Number(corps['capacite']);
      if (capacite < prises) {
        return erreur(
          409,
          'CAPACITE_INSUFFISANTE',
          `Des réservations ont déjà ${prises} tables dans cette zone : la capacité ne peut pas être plus petite`,
        );
      }
      const prixTable = String(corps['prixTable']);
      const prixM2 = corps['prixM2'] ? String(corps['prixM2']) : prixM2Defaut(prixTable);
      Object.assign(zone, {
        nom: String(corps['nom']),
        capacite,
        tablesRestantes: capacite - prises,
      });
      const nbReservations = DETAILS.get(zoneId)?.nbReservations ?? 0;
      DETAILS.set(zoneId, { prixTable, prixM2, nbReservations });
      const modifiee: ZoneTarifaire = {
        ...zone,
        prixTable,
        prixM2,
        remisePrecommandePct: Number(corps['remisePrecommandePct'] ?? 0),
        dateLimiteRemise: (corps['dateLimiteRemise'] as string | null) ?? null,
        nbReservations,
      };
      return ok(modifiee);
    }
    if (method === 'DELETE' && zoneId !== null) {
      const rang = festival.zones.findIndex((z) => z.id === zoneId);
      if (rang < 0) return erreur(404, 'INTROUVABLE', 'Zone tarifaire introuvable');
      if ((DETAILS.get(zoneId)?.nbReservations ?? 0) > 0) {
        return erreur(409, 'ZONE_RESERVEE', 'Des réservations ont des tables dans cette zone');
      }
      if (festival.zones.length <= 1)
        return erreur(409, 'DERNIERE_ZONE', 'Un festival a au moins une zone tarifaire');
      if (ZONES_PLAN.get(festival.id)?.some((z) => z.zoneTarifaireId === zoneId)) {
        return erreur(
          409,
          'ZONE_UTILISEE_PAR_LE_PLAN',
          'Une zone du plan est rattachée à cette zone tarifaire',
        );
      }
      festival.zones.splice(rang, 1);
      return ok(null, 204);
    }
  }

  // ---------- Comptes (administrateur, mot de passe saisi depuis moins de 15 min) ----------
  if (method === 'POST' && url === '/api/v1/auth/confirmation') {
    const compte = COMPTES.find((c) => c.id === connecte?.id);
    if (!compte) return erreur(401, 'NON_AUTHENTIFIE', 'Authentification requise');
    if (compte.motDePasse !== corps['motDePasse'])
      return erreur(401, 'IDENTIFIANTS_INVALIDES', 'Identifiants invalides');
    authentifieLe = Date.now();
    return ok(connecte);
  }
  const routeComptes = /^\/api\/v1\/utilisateurs(?:\/(\d+)(\/desactivation|\/activation)?)?$/.exec(
    url,
  );
  if (routeComptes) {
    if (!connecte) return erreur(401, 'NON_AUTHENTIFIE', 'Authentification requise');
    if (connecte.niveau !== 5) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
    if (Date.now() - authentifieLe >= DUREE_AUTHENTIFICATION_RECENTE_MS)
      return erreur(401, 'REAUTHENTIFICATION_REQUISE', 'Veuillez confirmer votre mot de passe');

    const compteId = routeComptes[1] ? Number(routeComptes[1]) : null;
    const login = String(corps['login'] ?? '').trim();
    const loginPris = COMPTES.some((c) => c.id !== compteId && c.login === login);

    if (compteId === null) {
      if (method === 'GET') {
        const page = Number(requete.params.get('page') ?? 1);
        const taille = Number(requete.params.get('taille') ?? 25);
        const elements = COMPTES.slice((page - 1) * taille, page * taille).map(versCompte);
        return ok({ elements, total: COMPTES.length });
      }
      if (method === 'POST') {
        if (loginPris) return erreur(409, 'LOGIN_DEJA_UTILISE', 'Ce login est déjà utilisé');
        const nouveau = {
          id: Math.max(...COMPTES.map((c) => c.id)) + 1,
          login,
          motDePasse: String(corps['motDePasse']),
          niveau: corps['niveau'] as Niveau,
          tresorier: corps['estTresorier'] === true,
        };
        COMPTES.push(nouveau);
        return ok(versCompte(nouveau), 201);
      }
    }

    const compte = COMPTES.find((c) => c.id === compteId);
    if (!compte) return erreur(404, 'INTROUVABLE', 'Utilisateur introuvable');
    if (method === 'GET') return ok(versCompte(compte));
    const dernierAdministrateur =
      compte.niveau === 5 &&
      !compte.inactif &&
      COMPTES.filter((c) => c.niveau === 5 && !c.inactif).length <= 1;
    const refusDernier = () =>
      erreur(409, 'DERNIER_ADMINISTRATEUR', 'Le dernier administrateur actif doit être conservé');
    if (method === 'PUT') {
      if (loginPris) return erreur(409, 'LOGIN_DEJA_UTILISE', 'Ce login est déjà utilisé');
      if (corps['niveau'] !== 5 && dernierAdministrateur) return refusDernier();
      compte.login = login;
      compte.niveau = corps['niveau'] as Niveau;
      compte.tresorier = corps['estTresorier'] === true;
      return ok(versCompte(compte));
    }
    if (method === 'PATCH' && routeComptes[2] === '/activation') {
      compte.inactif = false;
      return ok(versCompte(compte));
    }
    if (method === 'PATCH' && routeComptes[2] === '/desactivation') {
      if (dernierAdministrateur) return refusDernier();
      compte.inactif = true;
      return ok(versCompte(compte));
    }
  }

  // ---------- Structures et contacts (annexe C : lecture membre, écriture commercial) ----------
  const routeStructures = /^\/api\/v1\/structures(?:\/(\d+))?(?:\/contacts(?:\/(\d+))?)?$/.exec(
    url,
  );
  if (routeStructures) {
    if (!connecte) return erreur(401, 'NON_AUTHENTIFIE', 'Authentification requise');
    const structureId = routeStructures[1] ? Number(routeStructures[1]) : null;
    const routeContacts = url.includes('/contacts');
    const contactId = routeStructures[2] ? Number(routeStructures[2]) : null;
    const commercial = connecte.niveau >= 4;

    if (structureId === null) {
      if (method === 'GET') return listeStructures(requete.params);
      if (method === 'POST') {
        if (!commercial) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
        const saisie = saisieStructure(corps);
        if (!saisie.nom) return erreur(400, 'DONNEES_INVALIDES', 'Le nom est obligatoire');
        const nouvelle = { id: Math.max(0, ...STRUCTURES.map((x) => x.id)) + 1, ...saisie };
        STRUCTURES.push(nouvelle);
        return ok(nouvelle, 201);
      }
    }

    const cible = STRUCTURES.find((x) => x.id === structureId);
    if (!cible) return erreur(404, 'INTROUVABLE', 'Structure introuvable');

    if (!routeContacts) {
      if (method === 'GET') return ok(pourLecteur(cible));
      if (method === 'PUT') {
        if (!commercial) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
        const saisie = saisieStructure(corps);
        if (!saisie.nom) return erreur(400, 'DONNEES_INVALIDES', 'Le nom est obligatoire');
        Object.assign(cible, {
          ...saisie,
          estAssociation: cible.estAssociation,
          clientDouteux: cible.clientDouteux,
        });
        return ok(cible);
      }
    } else {
      if (method === 'GET' && contactId === null) {
        if (!commercial && !connecte.tresorier)
          return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
        return ok(CONTACTS.filter((c) => c.structureId === cible.id));
      }
      if (!commercial) return erreur(403, 'DROITS_INSUFFISANTS', 'Droits insuffisants');
      if (method === 'POST' && contactId === null) {
        const saisie = saisieContact(corps);
        if (!saisie.nom) return erreur(400, 'DONNEES_INVALIDES', 'Le nom est obligatoire');
        const contact: Contact = {
          id: Math.max(0, ...CONTACTS.map((c) => c.id)) + 1,
          structureId: cible.id,
          ...saisie,
        };
        CONTACTS.push(contact);
        return ok(contact, 201);
      }
      const rang = CONTACTS.findIndex((c) => c.id === contactId && c.structureId === cible.id);
      if (rang < 0) return erreur(404, 'INTROUVABLE', 'Contact introuvable');
      if (method === 'PUT') {
        const saisie = saisieContact(corps);
        if (!saisie.nom) return erreur(400, 'DONNEES_INVALIDES', 'Le nom est obligatoire');
        Object.assign(CONTACTS[rang], saisie);
        return ok(CONTACTS[rang]);
      }
      if (method === 'DELETE') {
        CONTACTS.splice(rang, 1);
        return ok(null, 204);
      }
    }
  }
  return erreur(404, 'INTROUVABLE', 'Route inconnue (API simulée)');
};
