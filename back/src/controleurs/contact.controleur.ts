import type { Request, Response } from 'express';
import { ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { ContactService } from '../services/contact.service.js';
import type { ContactSaisi } from '../types/contact.types.js';

function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/** Texte facultatif d'au plus `max` caractères ; absent, null ou vide : null. */
function lireTexteFacultatif(valeur: unknown, nom: string, max: number): string | null {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string' || valeur.trim().length > max) {
    throw invalide(`« ${nom} » doit être un texte de ${max} caractères au plus`);
  }
  return valeur.trim() === '' ? null : valeur.trim();
}

/** Identifiant passé dans l'URL : entier positif, sinon 404 (la ressource ne peut pas exister). */
function lireId(valeur: unknown): number {
  const n = typeof valeur === 'string' && /^\d{1,9}$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1) throw new ErreurIntrouvable();
  return n;
}

/** Vérifie le corps de POST et PUT ; longueurs : celles des colonnes de la table contact. */
export function lireContact(corps: unknown): ContactSaisi {
  const c = (corps ?? {}) as Record<string, unknown>;
  const nom = lireTexteFacultatif(c['nom'], 'nom', 80);
  if (nom === null) throw invalide('« nom » est obligatoire (80 caractères au plus)');
  const email = lireTexteFacultatif(c['email'], 'email', 160);
  if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw invalide('« email » doit être une adresse électronique valide');
  }
  return {
    nom,
    prenom: lireTexteFacultatif(c['prenom'], 'prenom', 80),
    telMobile: lireTexteFacultatif(c['telMobile'], 'telMobile', 30),
    telFixe: lireTexteFacultatif(c['telFixe'], 'telFixe', 30),
    fonction: lireTexteFacultatif(c['fonction'], 'fonction', 80),
    email,
  };
}

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
export function creerContactControleur(service: ContactService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.lister(lireId(req.params['id'])));
    },

    async ajouter(req: Request, res: Response): Promise<void> {
      const structureId = lireId(req.params['id']);
      const contact = await service.ajouter(structureId, lireContact(req.body));
      res
        .status(201)
        .location(`/api/v1/structures/${structureId}/contacts/${contact.id}`)
        .json(contact);
    },

    /** Remplacement complet : un champ facultatif absent est effacé. */
    async modifier(req: Request, res: Response): Promise<void> {
      const structureId = lireId(req.params['id']);
      const contactId = lireId(req.params['contactId']);
      res.status(200).json(await service.modifier(structureId, contactId, lireContact(req.body)));
    },

    async supprimer(req: Request, res: Response): Promise<void> {
      await service.supprimer(lireId(req.params['id']), lireId(req.params['contactId']));
      res.status(204).end();
    },
  };
}
