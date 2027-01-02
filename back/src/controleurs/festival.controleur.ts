import type { Request, Response } from 'express';
import { ErreurIntrouvable, ErreurMetier, ErreurNonAuthentifie } from '../erreurs.js';
import type { FestivalService } from '../services/festival.service.js';
import type {
  Archivage,
  FestivalModifie,
  NouveauFestival,
  NouvelleZone,
  Pagination,
} from '../types/festival.types.js';

const TAILLE_PAR_DEFAUT = 25;
const TAILLE_MAX = 100;

/** Lit un entier positif dans la chaîne de requête ; absent : valeur par défaut. */
function lireEntier(valeur: unknown, nom: string, defaut: number, max: number): number {
  if (valeur === undefined) return defaut;
  const n = typeof valeur === 'string' && /^\d+$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw new ErreurMetier(
      400,
      'DONNEES_INVALIDES',
      `Le paramètre « ${nom} » doit être un entier entre 1 et ${max}`,
    );
  }
  return n;
}

/** Valide ?page et ?taille (DAT, tableau 3). */
export function lirePagination(query: Request['query']): Pagination {
  return {
    page: lireEntier(query['page'], 'page', 1, 100_000),
    taille: lireEntier(query['taille'], 'taille', TAILLE_PAR_DEFAUT, TAILLE_MAX),
  };
}

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/** Texte non vide, sans espaces superflus, d'au plus `max` caractères. */
export function lireTexte(valeur: unknown, nom: string, max: number): string {
  if (typeof valeur !== 'string' || valeur.trim() === '' || valeur.trim().length > max) {
    throw invalide(`« ${nom} » est obligatoire (${max} caractères au plus)`);
  }
  return valeur.trim();
}

/** Date calendaire AAAA-MM-JJ qui existe vraiment (pas de 31 février). */
export function lireDate(valeur: unknown, nom: string): string {
  if (typeof valeur !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) {
    throw invalide(`« ${nom} » doit être une date au format AAAA-MM-JJ`);
  }
  const date = new Date(`${valeur}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== valeur) {
    throw invalide(`« ${nom} » n'est pas une date valide`);
  }
  return valeur;
}

/** Entier strictement positif. */
export function lireEntierPositif(valeur: unknown, nom: string, max = 1_000_000): number {
  if (typeof valeur !== 'number' || !Number.isInteger(valeur) || valeur < 1 || valeur > max) {
    throw invalide(`« ${nom} » doit être un entier positif`);
  }
  return valeur;
}

/** Montant en chaîne décimale, au plus deux décimales (DAT, tableau 3) : "120" ou "120.50". */
function lireMontant(valeur: unknown, nom: string): string {
  if (typeof valeur !== 'string' || !/^\d{1,6}(\.\d{1,2})?$/.test(valeur)) {
    throw invalide(`« ${nom} » doit être un montant comme "120.50"`);
  }
  return Number(valeur).toFixed(2);
}

/** Nombre décimal dans un intervalle (taille de table, pourcentage de remise). */
function lireNombre(valeur: unknown, nom: string, min: number, max: number): number {
  if (typeof valeur !== 'number' || !Number.isFinite(valeur) || valeur < min || valeur > max) {
    throw invalide(`« ${nom} » doit être un nombre entre ${min} et ${max}`);
  }
  return valeur;
}

/** Zone tarifaire saisie ; sans prixM2, le service applique le prix par défaut (prix de la table / 4,5). */
export function lireZone(valeur: unknown, libelle: string): NouvelleZone {
  const z = (valeur ?? {}) as Record<string, unknown>;
  const zone: NouvelleZone = {
    nom: lireTexte(z['nom'], `${libelle}.nom`, 40),
    capacite: lireEntierPositif(z['capacite'], `${libelle}.capacite`, 10_000),
    prixTable: lireMontant(z['prixTable'], `${libelle}.prixTable`),
    remisePrecommandePct:
      z['remisePrecommandePct'] === undefined
        ? 0
        : lireNombre(z['remisePrecommandePct'], `${libelle}.remisePrecommandePct`, 0, 100),
    dateLimiteRemise:
      z['dateLimiteRemise'] === undefined || z['dateLimiteRemise'] === null
        ? null
        : lireDate(z['dateLimiteRemise'], `${libelle}.dateLimiteRemise`),
  };
  if (z['prixM2'] !== undefined && z['prixM2'] !== null)
    zone.prixM2 = lireMontant(z['prixM2'], `${libelle}.prixM2`);
  return zone;
}

/** Identifiant passé dans l'URL (:id, :zoneId) : entier positif, sinon 404 (la ressource ne peut pas exister). */
export function lireId(valeur: unknown): number {
  const n = typeof valeur === 'string' && /^\d{1,9}$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1) throw new ErreurIntrouvable();
  return n;
}

/** Vérifie le corps de POST /festivals ; les règles métier sont dans le service. */
export function lireNouveauFestival(corps: unknown): NouveauFestival {
  const c = (corps ?? {}) as Record<string, unknown>;
  const festival: NouveauFestival = {
    nom: lireTexte(c['nom'], 'nom', 120),
    lieu: lireTexte(c['lieu'], 'lieu', 120),
    dateDebut: lireDate(c['dateDebut'], 'dateDebut'),
    dateFin: lireDate(c['dateFin'], 'dateFin'),
  };
  if (c['surfaceTotaleM2'] !== undefined)
    festival.surfaceTotaleM2 = lireEntierPositif(c['surfaceTotaleM2'], 'surfaceTotaleM2');
  if (c['tailleTableM2'] !== undefined)
    festival.tailleTableM2 = lireNombre(c['tailleTableM2'], 'tailleTableM2', 0.5, 99);
  // null : le festival ne propose pas de repas aux exposants.
  if (c['prixRepas'] === null) festival.prixRepas = null;
  else if (c['prixRepas'] !== undefined)
    festival.prixRepas = lireMontant(c['prixRepas'], 'prixRepas');

  if (c['copieDe'] !== undefined) {
    festival.copieDe = lireEntierPositif(c['copieDe'], 'copieDe', Number.MAX_SAFE_INTEGER);
    if (c['zones'] !== undefined) {
      throw invalide(
        'Avec « copieDe », les zones sont reprises du festival source : ne pas envoyer « zones »',
      );
    }
  } else {
    if (!Array.isArray(c['zones']) || c['zones'].length === 0 || c['zones'].length > 50) {
      throw invalide('« zones » doit contenir entre 1 et 50 zones tarifaires');
    }
    festival.zones = c['zones'].map((z, rang) => lireZone(z, `zones[${rang}]`));
  }
  return festival;
}

/**
 * Vérifie le corps de PUT /festivals/:id : remplacement complet, tous les champs sont obligatoires
 * (prixRepas vaut null si le festival ne propose pas de repas). Les zones ont leurs propres routes.
 */
export function lireFestivalModifie(corps: unknown): FestivalModifie {
  const c = (corps ?? {}) as Record<string, unknown>;
  if (c['zones'] !== undefined || c['copieDe'] !== undefined) {
    throw invalide('Les zones tarifaires se modifient par /festivals/:id/zones-tarifaires');
  }
  if (c['prixRepas'] === undefined) {
    throw invalide('« prixRepas » est obligatoire (null si le festival ne propose pas de repas)');
  }
  return {
    nom: lireTexte(c['nom'], 'nom', 120),
    lieu: lireTexte(c['lieu'], 'lieu', 120),
    dateDebut: lireDate(c['dateDebut'], 'dateDebut'),
    dateFin: lireDate(c['dateFin'], 'dateFin'),
    surfaceTotaleM2: lireEntierPositif(c['surfaceTotaleM2'], 'surfaceTotaleM2'),
    tailleTableM2: lireNombre(c['tailleTableM2'], 'tailleTableM2', 0.5, 99),
    prixRepas: c['prixRepas'] === null ? null : lireMontant(c['prixRepas'], 'prixRepas'),
  };
}

/** Vérifie le corps de PATCH /festivals/:id/archivage : { "estArchive": true | false }. */
export function lireArchivage(corps: unknown): Archivage {
  const c = (corps ?? {}) as Record<string, unknown>;
  if (typeof c['estArchive'] !== 'boolean')
    throw invalide('« estArchive » doit valoir true ou false');
  return { estArchive: c['estArchive'] };
}

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
export function creerFestivalControleur(service: FestivalService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      const connecte = req.utilisateur !== undefined;
      res.status(200).json(await service.listerPublic(lirePagination(req.query), connecte));
    },

    async creer(req: Request, res: Response): Promise<void> {
      if (!req.utilisateur) throw new ErreurNonAuthentifie();
      const festival = await service.creer(lireNouveauFestival(req.body), req.utilisateur.id);
      res.status(201).location(`/api/v1/festivals/${festival.id}`).json(festival);
    },

    /** GET /festivals/:id : forme publique pour le visiteur, paramètres en plus pour un compte connecté. */
    async trouver(req: Request, res: Response): Promise<void> {
      const festival = await service.trouver(
        lireId(req.params['id']),
        req.utilisateur !== undefined,
      );
      res.status(200).json(festival);
    },

    /** PUT /festivals/:id (administrateur). */
    async modifier(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      res.status(200).json(await service.modifier(id, lireFestivalModifie(req.body)));
    },

    /** DELETE /festivals/:id (administrateur) ; 409 si des réservations existent. */
    async supprimer(req: Request, res: Response): Promise<void> {
      await service.supprimer(lireId(req.params['id']));
      res.status(204).end();
    },

    /** PATCH /festivals/:id/archivage (administrateur). */
    async changerArchivage(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      const { estArchive } = lireArchivage(req.body);
      res.status(200).json(await service.changerArchivage(id, estArchive));
    },

    /** GET /festivals/:id/zones-tarifaires : forme publique pour le visiteur, prix pour un compte connecté. */
    async listerZones(req: Request, res: Response): Promise<void> {
      const zones = await service.listerZones(
        lireId(req.params['id']),
        req.utilisateur !== undefined,
      );
      res.status(200).json(zones);
    },

    async ajouterZone(req: Request, res: Response): Promise<void> {
      const festivalId = lireId(req.params['id']);
      const zone = await service.ajouterZone(festivalId, lireZone(req.body, 'zone'));
      res
        .status(201)
        .location(`/api/v1/festivals/${festivalId}/zones-tarifaires/${zone.id}`)
        .json(zone);
    },

    /** PUT /festivals/:id/zones-tarifaires/:zoneId : remplacement complet ; sans prixM2, prix par défaut. */
    async modifierZone(req: Request, res: Response): Promise<void> {
      const zone = await service.modifierZone(
        lireId(req.params['id']),
        lireId(req.params['zoneId']),
        lireZone(req.body, 'zone'),
      );
      res.status(200).json(zone);
    },

    async supprimerZone(req: Request, res: Response): Promise<void> {
      await service.supprimerZone(lireId(req.params['id']), lireId(req.params['zoneId']));
      res.status(204).end();
    },
  };
}
