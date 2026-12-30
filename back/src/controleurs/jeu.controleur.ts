import type { Request, Response } from 'express';
import { ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { JeuService } from '../services/jeu.service.js';
import type { FiltreJeux, JeuSaisi, Ordre, TriJeu } from '../types/jeu.types.js';
import { lirePagination } from './festival.controleur.js';

const TRIS: readonly TriJeu[] = ['nom', 'type', 'age'];
const ORDRES: readonly Ordre[] = ['asc', 'desc'];
const ENTIER_MAX = 2_147_483_647; // type INT de PostgreSQL

function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/** Identifiant de l'URL : entier positif, sinon 404. */
function lireId(valeur: unknown): number {
  const n = typeof valeur === 'string' && /^\d{1,9}$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1) throw new ErreurIntrouvable('Jeu introuvable');
  return n;
}

/** Entier entre `min` et `max`. */
function lireEntier(valeur: unknown, nom: string, min: number, max: number): number {
  if (typeof valeur !== 'number' || !Number.isInteger(valeur) || valeur < min || valeur > max) {
    throw invalide(`« ${nom} » doit être un entier entre ${min} et ${max}`);
  }
  return valeur;
}

/** Champ facultatif : absent ou null donne null. */
function lireEntierFacultatif(
  valeur: unknown,
  nom: string,
  min: number,
  max: number,
): number | null {
  return valeur === undefined || valeur === null ? null : lireEntier(valeur, nom, min, max);
}

/** Texte facultatif : absent, null ou vide donne null. */
function lireTexteFacultatif(valeur: unknown, nom: string, max: number): string | null {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string' || valeur.trim().length > max) {
    throw invalide(`« ${nom} » doit être un texte de ${max} caractères au plus`);
  }
  return valeur.trim() || null;
}

/** Vérifie le corps de POST /jeux et de PUT /jeux/:id (remplacement complet). */
export function lireJeu(corps: unknown): JeuSaisi {
  const c = (corps ?? {}) as Record<string, unknown>;
  const nom = lireTexteFacultatif(c['nom'], 'nom', 160);
  if (nom === null) throw invalide('« nom » est obligatoire (160 caractères au plus)');

  const jeu: JeuSaisi = {
    nom,
    auteurs: lireTexteFacultatif(c['auteurs'], 'auteurs', 255),
    editeurId: lireEntier(c['editeurId'], 'editeurId', 1, ENTIER_MAX),
    distributeurId: lireEntierFacultatif(c['distributeurId'], 'distributeurId', 1, ENTIER_MAX),
    typeJeuId: lireEntierFacultatif(c['typeJeuId'], 'typeJeuId', 1, ENTIER_MAX),
    ageMin: lireEntierFacultatif(c['ageMin'], 'ageMin', 0, 120),
    ageMax: lireEntierFacultatif(c['ageMax'], 'ageMax', 0, 120),
    nbJoueursMin: lireEntierFacultatif(c['nbJoueursMin'], 'nbJoueursMin', 1, 1000),
    nbJoueursMax: lireEntierFacultatif(c['nbJoueursMax'], 'nbJoueursMax', 1, 1000),
  };

  if (jeu.ageMin !== null && jeu.ageMax !== null && jeu.ageMin > jeu.ageMax) {
    throw invalide('« ageMin » ne peut pas dépasser « ageMax »');
  }
  if (
    jeu.nbJoueursMin !== null &&
    jeu.nbJoueursMax !== null &&
    jeu.nbJoueursMin > jeu.nbJoueursMax
  ) {
    throw invalide('« nbJoueursMin » ne peut pas dépasser « nbJoueursMax »');
  }
  return jeu;
}

/** Valide ?page, ?taille, ?tri, ?ordre et ?editeur. */
export function lireFiltreJeux(query: Request['query']): FiltreJeux {
  const tri = query['tri'] ?? 'nom';
  if (!TRIS.includes(tri as TriJeu)) throw invalide('« tri » doit valoir nom, type ou age');
  const ordre = query['ordre'] ?? 'asc';
  if (!ORDRES.includes(ordre as Ordre)) throw invalide('« ordre » doit valoir asc ou desc');

  const editeur = query['editeur'];
  if (editeur !== undefined && !(typeof editeur === 'string' && /^\d{1,9}$/.test(editeur))) {
    throw invalide('« editeur » doit être un identifiant');
  }
  return {
    ...lirePagination(query),
    tri: tri as TriJeu,
    ordre: ordre as Ordre,
    editeurId: editeur === undefined ? null : Number(editeur),
  };
}

export function creerJeuControleur(service: JeuService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.lister(lireFiltreJeux(req.query)));
    },

    async trouver(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.trouver(lireId(req.params['id'])));
    },

    async creer(req: Request, res: Response): Promise<void> {
      const jeu = await service.creer(lireJeu(req.body));
      res.status(201).location(`/api/v1/jeux/${jeu.id}`).json(jeu);
    },

    async modifier(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      res.status(200).json(await service.modifier(id, lireJeu(req.body)));
    },

    async supprimer(req: Request, res: Response): Promise<void> {
      await service.supprimer(lireId(req.params['id']));
      res.status(204).end();
    },

    async listerTypes(_req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.listerTypes());
    },
  };
}
