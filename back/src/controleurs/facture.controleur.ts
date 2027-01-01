import type { Request, Response } from 'express';
import { ErreurIntrouvable } from '../erreurs.js';
import type { FactureService } from '../services/facture.service.js';

/** Identifiant de l'URL : entier positif, sinon 404. */
function lireId(valeur: unknown, message: string): number {
  const n = typeof valeur === 'string' && /^\d{1,9}$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1) throw new ErreurIntrouvable(message);
  return n;
}

const lireReservationId = (req: Request) => lireId(req.params['id'], 'Réservation introuvable');

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
export function creerFactureControleur(service: FactureService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.lister(lireReservationId(req)));
    },

    /** Aucun corps à lire : tout le contenu de la facture vient de la réservation. */
    async creer(req: Request, res: Response): Promise<void> {
      const facture = await service.creer(
        lireReservationId(req),
        req.utilisateur!.id, // toujours présent : la route passe par authentifier
      );
      res.status(201).json(facture);
    },

    async annuler(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id'], 'Facture introuvable');
      res.status(200).json(await service.annuler(id, req.utilisateur!.id));
    },

    async rembourser(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id'], 'Facture introuvable');
      res.status(200).json(await service.rembourser(id));
    },
  };
}
