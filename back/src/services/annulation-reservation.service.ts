import type { Transactionneur } from '../db/transaction.js';
import { creerFactureDepot } from '../depots/facture.depot.js';
import { creerFestivalDepot } from '../depots/festival.depot.js';
import { creerReservationDepot } from '../depots/reservation.depot.js';
import { ErreurConflit, ErreurIntrouvable } from '../erreurs.js';
import type { Annulation } from '../types/facture.types.js';
import type { AnnulationReservation } from '../types/reservation.types.js';
import { annulerParAvoir } from './facture.service.js';
import { creerReservationService } from './reservation.service.js';

/**
 * Annulation d'une réservation et de ses factures (#83, règle « Annulation »). Service à part : il
 * touche à la fois aux réservations et aux factures.
 */
export function creerAnnulationReservationService(transaction: Transactionneur) {
  return {
    /**
     * Annule la réservation, sans la supprimer : ses tables redeviennent libres. Dans la même
     * transaction, chaque facture en cours est annulée par un avoir au nom du compte qui annule, même
     * s'il n'est pas trésorier (annexe G) ; le remboursement, lui, reste au trésorier.
     * Verrous dans le même ordre que la facturation : festival, factures, puis compteur.
     */
    async annuler(id: number, utilisateurId: number): Promise<AnnulationReservation> {
      return transaction(async (client) => {
        const reservations = creerReservationDepot(client);
        const factures = creerFactureDepot(client);
        const { trouver } = creerReservationService(reservations, transaction);

        const festivalId = await reservations.trouverFestivalId(id);
        if (festivalId === null) throw new ErreurIntrouvable('Réservation introuvable');
        await creerFestivalDepot(client).verrouillerFestival(festivalId);
        if ((await trouver(id)).statut === 'annulee') {
          throw new ErreurConflit('RESERVATION_DEJA_ANNULEE', 'Cette réservation est déjà annulée');
        }

        const annulations: Annulation[] = [];
        for (const factureId of await factures.verrouillerEnCours(id)) {
          annulations.push(await annulerParAvoir(factures, factureId, utilisateurId));
        }
        await reservations.changerStatut(id, 'annulee');
        return { reservation: await trouver(id), annulations };
      });
    },
  };
}

export type AnnulationReservationService = ReturnType<typeof creerAnnulationReservationService>;
