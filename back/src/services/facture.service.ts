import type { Transactionneur } from '../db/transaction.js';
import {
  creerFactureDepot,
  type FactureDepot,
  type LigneDePiece,
  type LignePiece,
} from '../depots/facture.depot.js';
import { creerFestivalDepot, STATUTS_SANS_TABLES } from '../depots/festival.depot.js';
import { creerReservationDepot } from '../depots/reservation.depot.js';
import { ErreurConflit, ErreurIntrouvable } from '../erreurs.js';
import type {
  Annulation,
  Facture,
  FacturesReservation,
  LigneAFacturer,
  TypePiece,
} from '../types/facture.types.js';
import type { PrixReservation } from '../types/reservation.types.js';
import { creerReservationService } from './reservation.service.js';

/** Numéro d'une pièce : F-000041 pour une facture, A-000042 pour un avoir (ADR-014). */
export function formaterNumero(type: TypePiece, numero: number): string {
  return `${type === 'facture' ? 'F' : 'A'}-${String(numero).padStart(6, '0')}`;
}

/** Recopie le prix de la réservation en lignes de facture, par exemple « Grand hall - 3 tables ». */
export function lignesAFacturer(prix: PrixReservation): LigneAFacturer[] {
  const lignes = prix.lignes.map((l) => ({
    libelle: `${l.nom} - ${l.nbTables} ${l.nbTables > 1 ? 'tables' : 'table'}`,
    quantite: l.nbTables,
    prixUnitaire: l.prixUnitaire,
    montant: l.montant,
  }));

  // Garde-fou : une facture ne se corrige pas. Si le prix compte un jour autre chose que les tables
  // (repas #60, remises #29), il faut d'abord ajouter les lignes correspondantes ici.
  const somme = lignes.reduce((total, l) => total + Math.round(Number(l.montant) * 100), 0);
  if (somme !== Math.round(Number(prix.total) * 100)) {
    throw new Error(`Lignes de facture incomplètes : ${somme / 100} au lieu de ${prix.total}`);
  }
  return lignes;
}

function versFacture(p: LignePiece, lignes: LigneDePiece[]): Facture {
  return {
    id: p.id,
    type: p.type,
    numero: p.numero,
    reservationId: p.reservation_id,
    avoirDeId: p.avoir_de_id,
    remplaceId: p.remplace_id,
    exposant: { nom: p.exposant_nom, adresse: p.exposant_adresse },
    lignes: lignes.map((l) => ({
      libelle: l.libelle,
      quantite: l.quantite,
      prixUnitaire: l.prix_unitaire,
      montant: l.montant,
    })),
    montantTotal: p.montant_total,
    statut: p.statut,
    emiseLe: p.emise_le,
    annuleeLe: p.annulee_le,
    rembourseeLe: p.remboursee_le,
  };
}

async function trouver(id: number, source: FactureDepot): Promise<Facture> {
  const piece = await source.trouverParId(id);
  if (!piece) throw new ErreurIntrouvable('Facture introuvable');
  return versFacture(piece, await source.listerLignes([id]));
}

/**
 * Annule une facture émise par un avoir total (ADR-014). À appeler dans une transaction, une fois le
 * festival et la facture verrouillés et son statut vérifié.
 */
export async function annulerParAvoir(
  ecriture: FactureDepot,
  id: number,
  creeePar: number,
): Promise<Annulation> {
  const numero = formaterNumero('avoir', await ecriture.prendreNumero());
  const avoirId = await ecriture.insererAvoir(id, numero, creeePar);
  const payee = await ecriture.aUnPaiementEncaisse(id);
  await ecriture.marquerAnnulee(id, payee ? 'a_rembourser' : 'annulee');
  return { facture: await trouver(id, ecriture), avoir: await trouver(avoirId, ecriture) };
}

/** Règles de facturation (ADR-003, ADR-007, ADR-014) ; ne connaît rien de HTTP (ADR-005). */
export function creerFactureService(depot: FactureDepot, transaction: Transactionneur) {
  return {
    async lister(reservationId: number): Promise<FacturesReservation> {
      if (!(await depot.reservationExiste(reservationId))) {
        throw new ErreurIntrouvable('Réservation introuvable');
      }
      const pieces = await depot.listerParReservation(reservationId);
      const lignes = await depot.listerLignes(pieces.map((p) => p.id));
      return {
        elements: pieces.map((p) =>
          versFacture(
            p,
            lignes.filter((l) => l.facture_id === p.id),
          ),
        ),
        total: pieces.length,
        resteAPayer: await depot.calculerResteAPayer(reservationId),
      };
    },

    /**
     * Crée la facture d'une réservation : numéro, coordonnées, lignes et total dans une transaction.
     * Le festival est verrouillé en premier, comme pour modifier une réservation (ADR-008) : le prix
     * ne change pas pendant la création, et deux créations simultanées passent l'une après l'autre.
     */
    async creer(reservationId: number, creeePar: number): Promise<Facture> {
      return transaction(async (client) => {
        const ecriture = creerFactureDepot(client);
        const reservations = creerReservationDepot(client);

        const festivalId = await reservations.trouverFestivalId(reservationId);
        if (festivalId === null) throw new ErreurIntrouvable('Réservation introuvable');
        await creerFestivalDepot(client).verrouillerFestival(festivalId);

        const reservation = await creerReservationService(reservations, transaction).trouver(
          reservationId,
        );
        if (!reservation.facturable) {
          throw new ErreurConflit(
            'RESERVATION_NON_FACTURABLE',
            "Les espaces réservés par l'association ne se facturent pas",
          );
        }
        if ((STATUTS_SANS_TABLES as readonly string[]).includes(reservation.statut)) {
          throw new ErreurConflit(
            'RESERVATION_INACTIVE',
            "Cette réservation est annulée ou l'exposant est absent : elle ne se facture pas",
          );
        }
        if (reservation.zones.length === 0) {
          throw new ErreurConflit('RIEN_A_FACTURER', 'Cette réservation ne contient aucune table');
        }
        const enCours = await ecriture.trouverNumeroEnCours(reservationId);
        if (enCours !== null) {
          throw new ErreurConflit(
            'FACTURE_DEJA_EMISE',
            `La facture ${enCours} est déjà émise : annulez-la avant d'en créer une autre`,
            { numero: enCours },
          );
        }

        const lignes = lignesAFacturer(reservation.prix);
        const numero = formaterNumero('facture', await ecriture.prendreNumero());
        const id = await ecriture.inserer(
          reservationId,
          numero,
          reservation.prix.total,
          creeePar,
          await ecriture.trouverARemplacer(reservationId),
        );
        await ecriture.insererLignes(id, lignes);
        return trouver(id, ecriture);
      });
    },

    /**
     * Annule une facture par un avoir total, dans une transaction (ADR-014) : la facture garde son
     * contenu et passe « annulée », ou « à rembourser » si elle a reçu un paiement.
     * Verrous dans le même ordre qu'à la création : festival, facture, puis compteur.
     */
    async annuler(id: number, creeePar: number): Promise<Annulation> {
      return transaction(async (client) => {
        const ecriture = creerFactureDepot(client);
        const piece = await ecriture.trouverParId(id);
        if (!piece) throw new ErreurIntrouvable('Facture introuvable');
        if (piece.type === 'avoir') {
          throw new ErreurConflit('AVOIR_NON_ANNULABLE', "Un avoir ne s'annule pas");
        }

        const festivalId = await creerReservationDepot(client).trouverFestivalId(
          piece.reservation_id,
        );
        await creerFestivalDepot(client).verrouillerFestival(festivalId!);
        await ecriture.verrouiller(id);
        const { statut } = await trouver(id, ecriture); // relu une fois verrouillée
        if (statut !== 'emise') {
          throw new ErreurConflit(
            'FACTURE_DEJA_ANNULEE',
            `La facture ${piece.numero} est déjà annulée`,
          );
        }

        return annulerParAvoir(ecriture, id, creeePar);
      });
    },

    /**
     * Note qu'une facture annulée a été remboursée : « à rembourser » passe à « remboursée », avec sa
     * date. Aucune nouvelle pièce : l'avoir existe depuis l'annulation (ADR-003, ADR-014).
     */
    async rembourser(id: number): Promise<Facture> {
      return transaction(async (client) => {
        const ecriture = creerFactureDepot(client);
        // Verrouillée avant la lecture : deux demandes simultanées ne la remboursent pas deux fois.
        if (!(await ecriture.verrouiller(id))) throw new ErreurIntrouvable('Facture introuvable');
        const { numero, statut } = await trouver(id, ecriture);
        if (statut !== 'a_rembourser') {
          throw new ErreurConflit(
            'RIEN_A_REMBOURSER',
            `La pièce ${numero} n'est pas à rembourser : seule une facture payée puis annulée l'est`,
          );
        }
        await ecriture.marquerRemboursee(id);
        return trouver(id, ecriture);
      });
    },
  };
}

export type FactureService = ReturnType<typeof creerFactureService>;
