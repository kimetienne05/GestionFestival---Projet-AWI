import type { Transactionneur } from '../db/transaction.js';
import {
  creerFestivalDepot,
  type FestivalDepot,
  type LigneFestival,
  type LigneZoneDetaillee,
  type LigneZoneOccupee,
  type ZoneAInserer,
} from '../depots/festival.depot.js';
import { ErreurConflit, ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type {
  FestivalPublic,
  Liste,
  NouveauFestival,
  NouvelleZone,
  Pagination,
  ZonePublique,
  ZoneTarifaire,
} from '../types/festival.types.js';

/**
 * Convertit une surface demandée en nombre de tables, arrondi au-dessus (BF12, Q23) :
 * 10 m² avec des tables de 4 m² donnent 3 tables. À utiliser à la création d'une réservation.
 * La petite marge évite qu'une erreur d'arrondi des flottants (8,000001) ajoute une table.
 */
export function tablesPourSurface(surfaceM2: number, tailleTableM2: number): number {
  if (!(surfaceM2 > 0) || !(tailleTableM2 > 0)) {
    throw new RangeError('La surface et la taille de table doivent être positives');
  }
  return Math.ceil(surfaceM2 / tailleTableM2 - 1e-9);
}

/** Construit la zone publique en recopiant seulement les champs autorisés (liste blanche, ADR-002). */
function versZonePublique(z: LigneZoneOccupee): ZonePublique {
  return {
    id: z.id,
    nom: z.nom,
    capacite: z.capacite,
    tablesRestantes: Math.max(0, z.capacite - z.tables_prises),
  };
}

function versFestivalPublic(f: LigneFestival, zones: ZonePublique[]): FestivalPublic {
  return {
    id: f.id,
    nom: f.nom,
    lieu: f.lieu,
    dateDebut: f.date_debut,
    dateFin: f.date_fin,
    creeLe: f.cree_le,
    zones,
  };
}

/**
 * Prix au m² par défaut d'une zone : prix de la table / 4,5 (UC2 des notes du client).
 * [à confirmer : les notes donnent aussi / 4 ; question ouverte n° 3 du document de besoin]
 * Le calcul se fait en centimes, sur des entiers : pas d'erreur d'arrondi des flottants.
 */
export const DIVISEUR_PRIX_M2 = 4.5;

export function prixM2ParDefaut(prixTable: string): string {
  const centimes = Math.round(Number(prixTable) * 100);
  return (Math.round(centimes / DIVISEUR_PRIX_M2) / 100).toFixed(2);
}

/** Complète une zone saisie avec son prix au m² (donné, ou calculé par défaut). */
function avecPrixM2(z: NouvelleZone): ZoneAInserer {
  return { ...z, prixM2: z.prixM2 ?? prixM2ParDefaut(z.prixTable) };
}

function versZoneTarifaire(z: LigneZoneDetaillee): ZoneTarifaire {
  return {
    ...versZonePublique(z),
    prixTable: z.prix_table,
    prixM2: z.prix_m2,
    remisePrecommandePct: z.remise_precommande_pct,
    dateLimiteRemise: z.date_limite_remise,
    nbReservations: z.nb_reservations,
  };
}

/** Taille d'une table par défaut, en m² (Q23). */
const TAILLE_TABLE_PAR_DEFAUT = 4;

function donneesInvalides(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/**
 * Règles métier des festivals ; ne connaît rien de HTTP (ADR-005).
 * `transaction` regroupe les écritures d'une création (festival, zones, dossiers des exposants).
 */

export function creerFestivalService(depot: FestivalDepot, transaction: Transactionneur) {
  return {
    /** Liste publique des festivals avec les tables disponibles, au total et par zone (BF12, UC2). */
    async listerPublic({ page, taille }: Pagination): Promise<Liste<FestivalPublic>> {
      const [total, festivals] = await Promise.all([
        depot.compter(),
        depot.lister(taille, (page - 1) * taille),
      ]);
      const zones = await depot.listerZonesOccupees(festivals.map((f) => f.id));

      const zonesParFestival = new Map<number, ZonePublique[]>();
      for (const z of zones) {
        const liste = zonesParFestival.get(z.festival_id) ?? [];
        liste.push(versZonePublique(z));
        zonesParFestival.set(z.festival_id, liste);
      }
      return {
        elements: festivals.map((f) => versFestivalPublic(f, zonesParFestival.get(f.id) ?? [])),
        total,
      };
    },

    /**
     * Crée un festival et ses zones tarifaires (UC1, administrateur), dans une seule transaction.
     * Avec copieDe, reprend le paramétrage du festival source et crée un dossier « pas contacté »
     * pour chacun de ses exposants (règle « Copie d'un festival », Q10, Q28).
     */
    async creer(donnees: NouveauFestival, createurId: number): Promise<FestivalPublic> {
      if (donnees.dateFin < donnees.dateDebut) {
        throw donneesInvalides('La date de fin doit être postérieure ou égale à la date de début');
      }

      let zones: NouvelleZone[];
      let surfaceTotaleM2: number | undefined = donnees.surfaceTotaleM2;
      let tailleTableM2: number | undefined = donnees.tailleTableM2;
      // undefined : non précisé ; null : pas de repas pour ce festival.
      let prixRepas: string | null | undefined = donnees.prixRepas;

      if (donnees.copieDe !== undefined) {
        const source = await depot.trouverParametres(donnees.copieDe);
        if (!source) throw new ErreurIntrouvable('Le festival à copier est introuvable');
        zones = await depot.listerZones(donnees.copieDe);
        surfaceTotaleM2 ??= source.surface_totale_m2;
        tailleTableM2 ??= Number(source.taille_table_m2);
        if (prixRepas === undefined) prixRepas = source.prix_repas;
      } else {
        zones = donnees.zones ?? [];
      }

      if (surfaceTotaleM2 === undefined)
        throw donneesInvalides('La surface totale est obligatoire');
      if (zones.length === 0) throw donneesInvalides('Un festival a au moins une zone tarifaire');
      const noms = zones.map((z) => z.nom.toLocaleLowerCase('fr'));
      if (new Set(noms).size !== noms.length) {
        throw donneesInvalides('Deux zones tarifaires ne peuvent pas porter le même nom');
      }

      const festivalAInserer = {
        nom: donnees.nom,
        lieu: donnees.lieu,
        dateDebut: donnees.dateDebut,
        dateFin: donnees.dateFin,
        surfaceTotaleM2,
        tailleTableM2: tailleTableM2 ?? TAILLE_TABLE_PAR_DEFAUT,
        prixRepas: prixRepas ?? null,
      };

      return transaction(async (client) => {
        const ecriture = creerFestivalDepot(client);
        const festival = await ecriture.inserer(festivalAInserer);
        const zonesCreees: ZonePublique[] = [];
        for (const zone of zones) {
          const id = await ecriture.insererZone(festival.id, avecPrixM2(zone));
          // Festival neuf : aucune table réservée.
          zonesCreees.push({
            id,
            nom: zone.nom,
            capacite: zone.capacite,
            tablesRestantes: zone.capacite,
          });
        }
        if (donnees.copieDe !== undefined) {
          await ecriture.copierExposants(donnees.copieDe, festival.id, createurId);
        }
        return versFestivalPublic(festival, zonesCreees);
      });
    },

    /**
     * Zones tarifaires d'un festival. Le visiteur n'en voit que la forme publique (ADR-002) ;
     * un compte connecté voit aussi les prix et la remise (annexe G).
     */
    async listerZones(
      festivalId: number,
      connecte: boolean,
    ): Promise<ZonePublique[] | ZoneTarifaire[]> {
      if (!(await depot.festivalExiste(festivalId)))
        throw new ErreurIntrouvable('Festival introuvable');
      const zones = await depot.listerZonesDetaillees(festivalId);
      return connecte ? zones.map(versZoneTarifaire) : zones.map(versZonePublique);
    },

    /** Ajoute une zone tarifaire à un festival existant (administrateur). */
    async ajouterZone(festivalId: number, zone: NouvelleZone): Promise<ZoneTarifaire> {
      const aInserer = avecPrixM2(zone);
      const id = await transaction(async (client) => {
        const ecriture = creerFestivalDepot(client);
        if (!(await ecriture.verrouillerFestival(festivalId)))
          throw new ErreurIntrouvable('Festival introuvable');
        return ecriture.insererZone(festivalId, aInserer);
      });
      return {
        id,
        nom: aInserer.nom,
        capacite: aInserer.capacite,
        tablesRestantes: aInserer.capacite, // zone neuve : aucune table réservée
        prixTable: aInserer.prixTable,
        prixM2: aInserer.prixM2,
        remisePrecommandePct: aInserer.remisePrecommandePct,
        dateLimiteRemise: aInserer.dateLimiteRemise,
        nbReservations: 0,
      };
    },

    /**
     * Supprime une zone tarifaire si aucune réservation n'y a de tables (notes du client, annexe G : 409 sinon).
     * Refusée aussi pour la dernière zone (un festival a au moins une zone, BF2) et pour une zone
     * à laquelle une zone du plan est rattachée (BF3). Verrous : festival puis zone (ADR-008),
     * pour qu'une réservation ne puisse pas s'ajouter pendant la vérification.
     */
    async supprimerZone(festivalId: number, zoneId: number): Promise<void> {
      await transaction(async (client) => {
        const ecriture = creerFestivalDepot(client);
        if (!(await ecriture.verrouillerFestival(festivalId)))
          throw new ErreurIntrouvable('Festival introuvable');
        const usage = await ecriture.verrouillerZone(festivalId, zoneId);
        if (!usage) throw new ErreurIntrouvable('Zone tarifaire introuvable');
        if (usage.nb_reservations > 0) {
          throw new ErreurConflit(
            'ZONE_RESERVEE',
            'Des réservations ont des tables dans cette zone : elle ne peut pas être supprimée',
          );
        }
        if (usage.nb_zones_plan > 0) {
          throw new ErreurConflit(
            'ZONE_UTILISEE_PAR_LE_PLAN',
            'Une zone du plan est rattachée à cette zone : changez-la d’abord',
          );
        }
        if (usage.nb_zones_festival <= 1) {
          throw new ErreurConflit('DERNIERE_ZONE', 'Un festival a au moins une zone tarifaire');
        }
        await ecriture.supprimerZone(zoneId);
      });
    },
  };
}

export type FestivalService = ReturnType<typeof creerFestivalService>;
