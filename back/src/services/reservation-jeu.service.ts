import type { Executeur } from '../db/pool.js';
import type { Transactionneur } from '../db/transaction.js';
import { creerFestivalDepot, STATUTS_SANS_TABLES } from '../depots/festival.depot.js';
import {
  creerReservationJeuDepot,
  type DossierReservation,
  type TablesReservees,
  type ZonePlanOccupee,
} from '../depots/reservation-jeu.depot.js';
import { ErreurConflit, ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { JeuDemande, JeuReserve } from '../types/reservation-jeu.types.js';

/** Total en centièmes de table : évite les erreurs d'arrondi des flottants. */
const centiemes = (jeux: JeuDemande[]) =>
  jeux.reduce((total, jeu) => total + Math.round(jeu.partTable * 100), 0);

const invalide = (message: string) => new ErreurMetier(400, 'DONNEES_INVALIDES', message);

/** Règle « Placement » : tables réservées et zones du plan. */
function verifierPlacement(
  jeux: JeuDemande[],
  reservees: TablesReservees[],
  zonesPlan: ZonePlanOccupee[],
): void {
  const total = reservees.reduce((somme, r) => somme + r.nbTables, 0);
  if (centiemes(jeux) > total * 100) {
    throw new ErreurConflit(
      'TABLES_RESERVEES_DEPASSEES',
      `Les jeux demandent plus que les ${total} table(s) réservée(s)`,
      { tablesReservees: total },
    );
  }

  for (const jeu of jeux) {
    if (jeu.zonePlanId === null) continue;
    const zone = zonesPlan.find((z) => z.id === jeu.zonePlanId);
    if (!zone) throw invalide('Zone du plan inconnue pour ce festival');
    if (!reservees.some((r) => r.zoneTarifaireId === zone.zoneTarifaireId)) {
      throw new ErreurConflit(
        'ZONE_PLAN_INCOMPATIBLE',
        `La réservation n'a pas de table dans la zone tarifaire de « ${zone.nom} »`,
        { zonePlanId: zone.id },
      );
    }
  }

  for (const reservee of reservees) {
    const ids = zonesPlan
      .filter((z) => z.zoneTarifaireId === reservee.zoneTarifaireId)
      .map((z) => z.id);
    const places = jeux.filter((j) => j.zonePlanId !== null && ids.includes(j.zonePlanId));
    if (centiemes(places) > reservee.nbTables * 100) {
      throw new ErreurConflit(
        'TABLES_RESERVEES_DEPASSEES',
        `Les jeux placés dépassent les ${reservee.nbTables} table(s) réservée(s) dans cette zone tarifaire`,
        { zoneTarifaireId: reservee.zoneTarifaireId, tablesReservees: reservee.nbTables },
      );
    }
  }

  for (const zone of zonesPlan) {
    const tables = Math.ceil(centiemes(jeux.filter((j) => j.zonePlanId === zone.id)) / 100);
    const libres = zone.nbTables - zone.tablesPrises;
    if (tables > 0 && tables > libres) {
      throw new ErreurConflit(
        'CAPACITE_ZONE_DEPASSEE',
        `Il ne reste que ${Math.max(0, libres)} table(s) dans la zone du plan « ${zone.nom} »`,
        { zonePlanId: zone.id, tablesDisponibles: Math.max(0, libres) },
      );
    }
  }
}

/**
 * Refuse (409) une modification de réservation que ses jeux déjà enregistrés ne respectent plus.
 * À appeler dans la même transaction, APRÈS l'écriture : l'erreur annule celle-ci.
 */
export async function verifierJeuxPlaces(
  client: Executeur,
  festivalId: number,
  reservationId: number,
): Promise<void> {
  const depot = creerReservationJeuDepot(client);
  const jeux = await depot.listerParReservation(reservationId);
  if (jeux.length === 0) return;
  verifierPlacement(
    jeux,
    await depot.listerTablesReservees(reservationId),
    await depot.listerZonesPlan(festivalId, reservationId),
  );
}

/** Jeux d'une réservation et leur place sur le plan ; ne connaît rien de HTTP (ADR-005). */
export function creerReservationJeuService(db: Executeur, transaction: Transactionneur) {
  /** 404 si la réservation n'existe pas, 409 si elle ne peut pas recevoir de jeux. */
  async function lireDossier(client: Executeur, id: number): Promise<DossierReservation> {
    const dossier = await creerReservationJeuDepot(client).trouverReservation(id);
    if (!dossier) throw new ErreurIntrouvable('Réservation introuvable');
    return dossier;
  }

  function verifierEtat({ validee, statut }: DossierReservation): void {
    if (!validee) {
      throw new ErreurConflit(
        'RESERVATION_NON_VALIDEE',
        "La réservation doit être validée avant d'ajouter des jeux",
      );
    }
    if ((STATUTS_SANS_TABLES as readonly string[]).includes(statut)) {
      throw new ErreurConflit('RESERVATION_INACTIVE', "Cette réservation n'a plus de tables");
    }
  }

  return {
    async lister(reservationId: number): Promise<JeuReserve[]> {
      verifierEtat(await lireDossier(db, reservationId));
      return creerReservationJeuDepot(db).listerParReservation(reservationId);
    },

    /** Remplace la liste des jeux ; zonePlanId null permet de placer plus tard. */
    async remplacer(reservationId: number, jeux: JeuDemande[]): Promise<JeuReserve[]> {
      return transaction(async (client) => {
        // Verrou du festival (ADR-008), puis relecture : le dossier a pu changer en attendant.
        const { festivalId } = await lireDossier(client, reservationId);
        await creerFestivalDepot(client).verrouillerFestival(festivalId);
        verifierEtat(await lireDossier(client, reservationId));

        const depot = creerReservationJeuDepot(client);
        const ids = jeux.map((j) => j.jeuId);
        if ((await depot.compterJeuxExistants(ids)) !== ids.length) {
          throw invalide('Un des jeux demandés est inconnu');
        }
        verifierPlacement(
          jeux,
          await depot.listerTablesReservees(reservationId),
          await depot.listerZonesPlan(festivalId, reservationId),
        );
        await depot.remplacer(reservationId, jeux);
        return depot.listerParReservation(reservationId);
      });
    },
  };
}

export type ReservationJeuService = ReturnType<typeof creerReservationJeuService>;
