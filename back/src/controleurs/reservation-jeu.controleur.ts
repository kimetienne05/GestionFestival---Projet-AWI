import type { Request, Response } from 'express';
import { ErreurMetier } from '../erreurs.js';
import type { ReservationJeuService } from '../services/reservation-jeu.service.js';
import type { JeuDemande } from '../types/reservation-jeu.types.js';
import { lireEntierPositif, lireId } from './festival.controleur.js';

const ID_MAX = 2_147_483_647; // INT de PostgreSQL

const invalide = (message: string) => new ErreurMetier(400, 'DONNEES_INVALIDES', message);

/** Tables d'une ligne : positif, au plus deux décimales, sous la limite de NUMERIC(4,2). */
function lirePartTable(valeur: unknown, nom: string): number {
  if (
    typeof valeur !== 'number' ||
    !(valeur > 0 && valeur <= 99.99) ||
    Number(valeur.toFixed(2)) !== valeur
  ) {
    throw invalide(`« ${nom} » doit être un nombre entre 0.01 et 99.99 (deux décimales au plus)`);
  }
  return valeur;
}

function lireJeu(valeur: unknown, i: number): JeuDemande {
  const j = (valeur ?? {}) as Record<string, unknown>;
  const nom = `jeux[${i}]`;
  return {
    jeuId: lireEntierPositif(j['jeuId'], `${nom}.jeuId`, ID_MAX),
    nbExemplaires: lireEntierPositif(j['nbExemplaires'], `${nom}.nbExemplaires`, 1_000),
    partTable: lirePartTable(j['partTable'], `${nom}.partTable`),
    zonePlanId:
      j['zonePlanId'] === undefined || j['zonePlanId'] === null
        ? null
        : lireEntierPositif(j['zonePlanId'], `${nom}.zonePlanId`, ID_MAX),
  };
}

/** Corps de PUT /reservations/:id/jeux : { "jeux": [...] }, la liste complète. */
export function lireJeuxReserves(corps: unknown): JeuDemande[] {
  const liste = ((corps ?? {}) as Record<string, unknown>)['jeux'];
  if (!Array.isArray(liste) || liste.length > 500) {
    throw invalide('« jeux » doit être une liste de 500 jeux au plus');
  }
  const jeux = liste.map(lireJeu);
  if (new Set(jeux.map((j) => j.jeuId)).size !== jeux.length) {
    throw invalide('Un même jeu ne peut apparaître qu’une fois : utilisez « nbExemplaires »');
  }
  return jeux;
}

export function creerReservationJeuControleur(service: ReservationJeuService) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.lister(lireId(req.params['id'])));
    },

    async remplacer(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      res.status(200).json(await service.remplacer(id, lireJeuxReserves(req.body)));
    },
  };
}
