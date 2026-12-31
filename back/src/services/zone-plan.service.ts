import type { Executeur } from '../db/pool.js';
import type { Transactionneur } from '../db/transaction.js';
import { creerFestivalDepot, type FestivalDepot } from '../depots/festival.depot.js';
import {
  creerZonePlanDepot,
  type UsageZonePlan,
  type ZonePlanDepot,
} from '../depots/zone-plan.depot.js';
import { ErreurConflit, ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { NouvelleZonePlan, ZonePlan } from '../types/zone-plan.types.js';

/**
 * Règles des zones du plan (BF3, annexe G) ; ne connaît rien de HTTP (ADR-005).
 * Les écritures verrouillent le festival, puis la zone (ADR-008) : ni la zone tarifaire rattachée
 * ni les jeux placés ne changent pendant la vérification.
 */
export function creerZonePlanService(
  festivals: FestivalDepot,
  zonesPlan: ZonePlanDepot,
  transaction: Transactionneur,
) {
  /** Dépôt d'écriture, une fois le festival verrouillé ; 404 s'il n'existe pas. */
  async function ouvrir(client: Executeur, festivalId: number): Promise<ZonePlanDepot> {
    if (!(await creerFestivalDepot(client).verrouillerFestival(festivalId)))
      throw new ErreurIntrouvable('Festival introuvable');
    return creerZonePlanDepot(client);
  }

  async function verrouillerZone(
    depot: ZonePlanDepot,
    festivalId: number,
    zoneId: number,
  ): Promise<UsageZonePlan> {
    const usage = await depot.verrouiller(festivalId, zoneId);
    if (!usage) throw new ErreurIntrouvable('Zone du plan introuvable');
    return usage;
  }

  async function verifierZoneTarifaire(
    depot: ZonePlanDepot,
    festivalId: number,
    zoneTarifaireId: number,
  ): Promise<void> {
    if (!(await depot.zoneTarifaireDuFestival(festivalId, zoneTarifaireId))) {
      throw new ErreurMetier(
        400,
        'DONNEES_INVALIDES',
        '« zoneTarifaireId » doit être une zone tarifaire de ce festival',
      );
    }
  }

  return {
    /** Festival archivé : introuvable pour le visiteur, comme sa fiche et ses zones tarifaires. */
    async lister(festivalId: number, connecte: boolean): Promise<ZonePlan[]> {
      const festival = await festivals.trouverParId(festivalId);
      if (!festival || (festival.est_archive && !connecte))
        throw new ErreurIntrouvable('Festival introuvable');
      return zonesPlan.listerParFestival(festivalId);
    },

    async ajouter(festivalId: number, zone: NouvelleZonePlan): Promise<ZonePlan> {
      return transaction(async (client) => {
        const depot = await ouvrir(client, festivalId);
        await verifierZoneTarifaire(depot, festivalId, zone.zoneTarifaireId);
        return depot.inserer(festivalId, zone);
      });
    },

    /**
     * Modifie une zone du plan sans casser la règle « Placement » : un jeu reste dans une zone liée
     * à une zone tarifaire de sa réservation, et les jeux placés tiennent sur les tables de la zone.
     */
    async modifier(festivalId: number, zoneId: number, zone: NouvelleZonePlan): Promise<ZonePlan> {
      return transaction(async (client) => {
        const depot = await ouvrir(client, festivalId);
        const usage = await verrouillerZone(depot, festivalId, zoneId);
        await verifierZoneTarifaire(depot, festivalId, zone.zoneTarifaireId);
        if (usage.nb_jeux > 0 && zone.zoneTarifaireId !== usage.zone_tarifaire_id) {
          throw new ErreurConflit(
            'ZONE_OCCUPEE',
            'Des jeux sont placés dans cette zone du plan : sa zone tarifaire ne peut pas changer',
          );
        }
        if (zone.nbTables < usage.tables_occupees) {
          const minimum = Math.ceil(usage.tables_occupees);
          throw new ErreurConflit(
            'CAPACITE_INSUFFISANTE',
            `Les jeux placés dans cette zone du plan occupent déjà ${minimum} table(s) : elle ne peut pas en avoir moins`,
            { tablesOccupees: minimum },
          );
        }
        return depot.modifier(zoneId, zone);
      });
    },

    /** Refusée si des jeux y sont placés (annexe G) ou si c'est la dernière zone du plan (BF3). */
    async supprimer(festivalId: number, zoneId: number): Promise<void> {
      await transaction(async (client) => {
        const depot = await ouvrir(client, festivalId);
        const usage = await verrouillerZone(depot, festivalId, zoneId);
        if (usage.nb_jeux > 0) {
          throw new ErreurConflit(
            'ZONE_OCCUPEE',
            'Des jeux sont placés dans cette zone du plan : elle ne peut pas être supprimée',
          );
        }
        if (usage.nb_zones_festival <= 1) {
          throw new ErreurConflit('DERNIERE_ZONE', 'Un festival garde au moins une zone du plan');
        }
        await depot.supprimer(zoneId);
      });
    },
  };
}

export type ZonePlanService = ReturnType<typeof creerZonePlanService>;
