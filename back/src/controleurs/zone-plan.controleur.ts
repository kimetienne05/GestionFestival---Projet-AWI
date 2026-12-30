import type { Request, Response } from 'express';
import type { ZonePlanService } from '../services/zone-plan.service.js';
import type { NouvelleZonePlan } from '../types/zone-plan.types.js';
import { lireEntierPositif, lireId, lireTexte } from './festival.controleur.js';

const ID_MAX = 2_147_483_647; // INT de PostgreSQL

/** Vérifie le corps de POST et PUT /festivals/:id/zones-plan : tous les champs sont obligatoires. */
export function lireZonePlan(corps: unknown): NouvelleZonePlan {
  const c = (corps ?? {}) as Record<string, unknown>;
  return {
    nom: lireTexte(c['nom'], 'nom', 80),
    nbTables: lireEntierPositif(c['nbTables'], 'nbTables', 10_000),
    zoneTarifaireId: lireEntierPositif(c['zoneTarifaireId'], 'zoneTarifaireId', ID_MAX),
  };
}

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
export function creerZonePlanControleur(service: ZonePlanService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      const connecte = req.utilisateur !== undefined;
      res.status(200).json(await service.lister(lireId(req.params['id']), connecte));
    },

    async ajouter(req: Request, res: Response): Promise<void> {
      const festivalId = lireId(req.params['id']);
      const zone = await service.ajouter(festivalId, lireZonePlan(req.body));
      res.status(201).location(`/api/v1/festivals/${festivalId}/zones-plan/${zone.id}`).json(zone);
    },

    async modifier(req: Request, res: Response): Promise<void> {
      const zone = await service.modifier(
        lireId(req.params['id']),
        lireId(req.params['zoneId']),
        lireZonePlan(req.body),
      );
      res.status(200).json(zone);
    },

    async supprimer(req: Request, res: Response): Promise<void> {
      await service.supprimer(lireId(req.params['id']), lireId(req.params['zoneId']));
      res.status(204).end();
    },
  };
}
