import type { Executeur } from '../db/pool.js';
import type { Transactionneur } from '../db/transaction.js';
import { creerFestivalDepot } from '../depots/festival.depot.js';
import { creerReservationDepot, type LigneOccupation } from '../depots/reservation.depot.js';
import { ErreurConflit, ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { DemandeZone, DetailsCapacite } from '../types/reservation.types.js';

/** Additionne une valeur sur toutes les lignes. */
function somme<T>(lignes: T[], valeur: (ligne: T) => number): number {
  return lignes.reduce((total, ligne) => total + valeur(ligne), 0);
}

/**
 * Compare la demande à la place disponible ; null si tout tient.
 * Une demande qui ne prend pas plus de tables qu'avant est toujours acceptée : si le festival
 * est déjà trop plein (surface réduite après coup), un exposant peut quand même rendre des tables.
 *
 * Deux limites : la capacité de chaque zone, et l'espace total du festival.
 */
export function chercherDepassement(
  demandes: DemandeZone[],
  occupation: LigneOccupation[],
  tablesMaximum: number,
): DetailsCapacite | null {
  const demandeParZone = new Map(demandes.map((d) => [d.zoneId, d.nbTables]));

  const zones = occupation.flatMap((z) => {
    const demandees = demandeParZone.get(z.zone_id) ?? 0;
    const restantes = Math.max(0, z.capacite - z.tables_autres);
    if (demandees <= restantes || demandees <= z.tables_actuelles) return [];
    return [{ id: z.zone_id, nom: z.nom, tablesDemandees: demandees, tablesRestantes: restantes }];
  });

  const demandees = somme(demandes, (d) => d.nbTables);
  const actuelles = somme(occupation, (z) => z.tables_actuelles);
  const restantes = Math.max(0, tablesMaximum - somme(occupation, (z) => z.tables_autres));
  const festival =
    demandees > restantes && demandees > actuelles
      ? { tablesDemandees: demandees, tablesRestantes: restantes }
      : null;

  return zones.length > 0 || festival ? { zones, festival } : null;
}

/** Phrase affichée à l'utilisateur, par exemple « Plus assez de tables : Grand hall (reste 2) ». */
function messageDepassement({ zones, festival }: DetailsCapacite): string {
  const manques = zones.map((z) => `${z.nom} (reste ${z.tablesRestantes})`);
  if (festival) manques.push(`ensemble du festival (reste ${festival.tablesRestantes})`);
  return `Plus assez de tables : ${manques.join(', ')}`;
}

/**
 * Verrouille le festival puis les zones demandées, recompte les tables libres et refuse (409)
 * un dépassement (ADR-008). À appeler dans une transaction, AVANT toute écriture : les verrous
 * tiennent jusqu'à la fin de la transaction, donc personne ne prend ces tables entre-temps.
 * `reservationId` vaut null à la création ; sinon ses tables actuelles ne sont pas comptées deux fois.
 */
export async function verifierCapacite(
  client: Executeur,
  festivalId: number,
  reservationId: number | null,
  demandes: DemandeZone[],
): Promise<void> {
  const depot = creerReservationDepot(client);

  if (!(await creerFestivalDepot(client).verrouillerFestival(festivalId))) {
    throw new ErreurIntrouvable('Festival introuvable');
  }
  const trouvees = await depot.verrouillerZones(
    festivalId,
    demandes.map((d) => d.zoneId),
  );
  const inconnue = demandes.find((d) => !trouvees.includes(d.zoneId));
  if (inconnue) {
    throw new ErreurMetier(
      400,
      'DONNEES_INVALIDES',
      `La zone tarifaire ${inconnue.zoneId} n'existe pas dans ce festival`,
    );
  }

  const depassement = chercherDepassement(
    demandes,
    await depot.listerOccupation(festivalId, reservationId),
    await depot.trouverTablesMaximum(festivalId),
  );
  if (depassement) {
    throw new ErreurConflit('CAPACITE_DEPASSEE', messageDepassement(depassement), depassement);
  }
}

/** Règles métier des réservations ; ne connaît rien de HTTP (ADR-005). */
export function creerReservationService(transaction: Transactionneur) {
  return {
    /** Remplace les tables d'une réservation, si la place le permet : tout est enregistré, ou rien. */
    async modifierZones(reservationId: number, demandes: DemandeZone[]): Promise<void> {
      await transaction(async (client) => {
        const depot = creerReservationDepot(client);
        const festivalId = await depot.trouverFestivalId(reservationId);
        if (festivalId === null) throw new ErreurIntrouvable('Réservation introuvable');

        await verifierCapacite(client, festivalId, reservationId, demandes);
        await depot.remplacerZones(reservationId, demandes);
      });
    },
  };
}

export type ReservationService = ReturnType<typeof creerReservationService>;
