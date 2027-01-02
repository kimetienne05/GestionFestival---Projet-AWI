import type { Request, Response } from 'express';
import { ErreurMetier } from '../erreurs.js';
import type { StructureService } from '../services/structure.service.js';
import {
  ROLES_STRUCTURE,
  type RechercheStructures,
  type RoleStructure,
  type StructureSaisie,
} from '../types/structure.types.js';
import { lireId } from './festival.controleur.js';

/**
 * Taille de page : 25 par défaut (DAT, tableau 3). Le maximum est plus grand que pour les festivals :
 * le front charge toute la liste (environ 150 structures dans les données fournies) pour la filtrer
 * et pour proposer les éditeurs dans les fiches de jeux.
 */
const TAILLE_PAR_DEFAUT = 25;
const TAILLE_MAX = 500;

function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/** Texte obligatoire, sans espaces superflus, d'au plus `max` caractères. */
function lireTexte(valeur: unknown, nom: string, max: number): string {
  if (typeof valeur !== 'string' || valeur.trim() === '' || valeur.trim().length > max) {
    throw invalide(`« ${nom} » est obligatoire (${max} caractères au plus)`);
  }
  return valeur.trim();
}

/** Texte facultatif : absent, null ou vide donnent null. */
function lireTexteFacultatif(valeur: unknown, nom: string, max: number): string | null {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string' || valeur.trim().length > max) {
    throw invalide(`« ${nom} » doit être un texte de ${max} caractères au plus`);
  }
  return valeur.trim() === '' ? null : valeur.trim();
}

/** Adresse électronique facultative, de forme simple : quelque chose@domaine.extension. */
function lireEmail(valeur: unknown, nom: string): string | null {
  const email = lireTexteFacultatif(valeur, nom, 160);
  if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw invalide(`« ${nom} » n'est pas une adresse électronique valide`);
  }
  return email;
}

/**
 * Adresse de logo facultative, en https seulement : `javascript:` serait dangereux dans une page,
 * et une image http serait bloquée sur le site en HTTPS.
 */
function lireUrlHttps(valeur: unknown, nom: string): string | null {
  const url = lireTexteFacultatif(valeur, nom, 255);
  if (url !== null && !(/^https:\/\/\S+$/i.test(url) && URL.canParse(url))) {
    throw invalide(`« ${nom} » doit être une adresse qui commence par https://`);
  }
  return url;
}

function lireBooleen(valeur: unknown, nom: string): boolean {
  if (typeof valeur !== 'boolean') throw invalide(`« ${nom} » doit valoir true ou false`);
  return valeur;
}

/** Entier de la chaîne de requête ; absent : valeur par défaut. */
function lireEntierRequete(valeur: unknown, nom: string, defaut: number, max: number): number {
  if (valeur === undefined) return defaut;
  const n = typeof valeur === 'string' && /^\d{1,6}$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw invalide(`Le paramètre « ${nom} » doit être un entier entre 1 et ${max}`);
  }
  return n;
}

/**
 * Lit les paramètres de GET /structures :
 * ?role=editeur,exposant (l'un des rôles) &recherche=… &tri=nom|ville &ordre=asc|desc &page &taille.
 */
export function lireRechercheStructures(query: Request['query']): RechercheStructures {
  const roles: RoleStructure[] = [];
  const role = query['role'];
  if (role !== undefined) {
    if (typeof role !== 'string') throw invalide('Le paramètre « role » doit être un texte');
    for (const r of role.split(',').filter((x) => x !== '')) {
      if (!ROLES_STRUCTURE.includes(r as RoleStructure)) {
        throw invalide(`Rôle inconnu : « ${r} » (attendu : ${ROLES_STRUCTURE.join(', ')})`);
      }
      roles.push(r as RoleStructure);
    }
  }

  const recherche = query['recherche'];
  if (recherche !== undefined && (typeof recherche !== 'string' || recherche.length > 120)) {
    throw invalide('Le paramètre « recherche » doit être un texte de 120 caractères au plus');
  }

  const tri = query['tri'] ?? 'nom';
  if (tri !== 'nom' && tri !== 'ville') {
    throw invalide('Le paramètre « tri » doit valoir nom ou ville');
  }
  const ordre = query['ordre'] ?? 'asc';
  if (ordre !== 'asc' && ordre !== 'desc') {
    throw invalide('Le paramètre « ordre » doit valoir asc ou desc');
  }

  return {
    roles,
    recherche: typeof recherche === 'string' && recherche.trim() !== '' ? recherche.trim() : null,
    tri,
    croissant: ordre === 'asc',
    page: lireEntierRequete(query['page'], 'page', 1, 100_000),
    taille: lireEntierRequete(query['taille'], 'taille', TAILLE_PAR_DEFAUT, TAILLE_MAX),
  };
}

/**
 * Vérifie le corps de POST /structures et de PUT /structures/:id (remplacement complet).
 * « estAssociation » et « clientDouteux » ne se modifient pas ici : ils sont refusés.
 */
export function lireStructure(corps: unknown): StructureSaisie {
  const c = (corps ?? {}) as Record<string, unknown>;
  for (const champ of ['estAssociation', 'clientDouteux']) {
    if (c[champ] !== undefined) throw invalide(`« ${champ} » ne se modifie pas par cette route`);
  }
  return {
    nom: lireTexte(c['nom'], 'nom', 120),
    email: lireEmail(c['email'], 'email'),
    telephone: lireTexteFacultatif(c['telephone'], 'telephone', 30),
    adresse: lireTexteFacultatif(c['adresse'], 'adresse', 255),
    ville: lireTexteFacultatif(c['ville'], 'ville', 80),
    pays: lireTexteFacultatif(c['pays'], 'pays', 60),
    logoUrl: lireUrlHttps(c['logoUrl'], 'logoUrl'),
    estEditeur: lireBooleen(c['estEditeur'] ?? false, 'estEditeur'),
    estDistributeur: lireBooleen(c['estDistributeur'] ?? false, 'estDistributeur'),
    estExposant: lireBooleen(c['estExposant'] ?? false, 'estExposant'),
  };
}

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
export function creerStructureControleur(service: StructureService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      const recherche = lireRechercheStructures(req.query);
      res.status(200).json(await service.lister(recherche, req.utilisateur!));
    },

    async trouver(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.trouver(lireId(req.params['id']), req.utilisateur!));
    },

    async creer(req: Request, res: Response): Promise<void> {
      const structure = await service.creer(lireStructure(req.body));
      res.status(201).location(`/api/v1/structures/${structure.id}`).json(structure);
    },

    async modifier(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      res.status(200).json(await service.modifier(id, lireStructure(req.body)));
    },

    async supprimer(req: Request, res: Response): Promise<void> {
      await service.supprimer(lireId(req.params['id']));
      res.status(204).end();
    },
  };
}
