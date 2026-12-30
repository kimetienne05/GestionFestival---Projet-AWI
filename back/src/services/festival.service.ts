import type { Transactionneur } from '../db/transaction.js';
import {
  creerFestivalDepot,
  type FestivalDepot,
  type LigneFestival,
  type LigneFestivalDetaille,
  type LigneZoneDetaillee,
  type LigneZoneOccupee,
  type ZoneAInserer,
} from '../depots/festival.depot.js';
import { ErreurConflit, ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type {
  FestivalDetaille,
  FestivalModifie,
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
    estArchive: f.est_archive,
    zones,
  };
}

/** Ajoute à la forme publique les paramètres du festival (compte connecté seulement). */
function versFestivalDetaille(f: LigneFestivalDetaille, zones: ZonePublique[]): FestivalDetaille {
  return {
    ...versFestivalPublic(f, zones),
    surfaceTotaleM2: f.surface_totale_m2,
    tailleTableM2: f.taille_table_m2,
    prixRepas: f.prix_repas,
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
    /**
     * Liste publique des festivals avec les tables disponibles, au total et par zone (BF12, UC2).
     * Le visiteur ne voit pas les festivals archivés ; un compte connecté les voit tous.
     */
    async listerPublic(
      { page, taille }: Pagination,
      connecte: boolean,
    ): Promise<Liste<FestivalPublic>> {
      const [total, festivals] = await Promise.all([
        depot.compter(connecte),
        depot.lister(taille, (page - 1) * taille, connecte),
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
     * Détail d'un festival et ses disponibilités (annexe G, public). Le visiteur n'en voit que
     * la forme publique (ADR-002) ; un compte connecté voit aussi surface, taille de table et prix du repas.
     * Festival archivé : introuvable pour le visiteur, comme dans la liste.
     */
    async trouver(id: number, connecte: boolean): Promise<FestivalPublic | FestivalDetaille> {
      const festival = await depot.trouverParId(id);
      if (!festival || (festival.est_archive && !connecte))
        throw new ErreurIntrouvable('Festival introuvable');
      const zones = (await depot.listerZonesOccupees([id])).map(versZonePublique);
      return connecte ? versFestivalDetaille(festival, zones) : versFestivalPublic(festival, zones);
    },

    /**
     * Archive ou désarchive un festival (administrateur). Simple étiquette, décidée par l'équipe :
     * le festival reste modifiable, et visible des comptes connectés ; le visiteur ne le voit plus. [ADR et DAT à mettre à jour par l'équipe]
     */
    async changerArchivage(id: number, estArchive: boolean): Promise<FestivalDetaille> {
      if (!(await depot.changerArchivage(id, estArchive)))
        throw new ErreurIntrouvable('Festival introuvable');
      const festival = await depot.trouverParId(id);
      if (!festival) throw new ErreurIntrouvable('Festival introuvable');
      const zones = (await depot.listerZonesOccupees([id])).map(versZonePublique);
      return versFestivalDetaille(festival, zones);
    },

    /**
     * Modifie les informations et paramètres d'un festival (BF1, administrateur).
     * Garde-fous (règle « Limite de commande ») :
     * - la surface ne descend pas sous l'espace déjà réservé (tables prises × taille d'une table) ;
     * - la taille d'une table ne change plus dès que des réservations actives ont des tables :
     *   leurs demandes en m² ont été converties en tables avec l'ancienne taille.
     * Le festival est verrouillé pendant la vérification (ADR-008) : aucune réservation ne s'ajoute entre-temps.
     * [à confirmer : somme des capacités des zones = surface / taille de table, question ouverte n° 2 (Q25)]
     */
    async modifier(id: number, donnees: FestivalModifie): Promise<FestivalDetaille> {
      if (donnees.dateFin < donnees.dateDebut) {
        throw donneesInvalides('La date de fin doit être postérieure ou égale à la date de début');
      }
      return transaction(async (client) => {
        const ecriture = creerFestivalDepot(client);
        if (!(await ecriture.verrouillerFestival(id)))
          throw new ErreurIntrouvable('Festival introuvable');
        const actuel = await ecriture.trouverParId(id);
        if (!actuel) throw new ErreurIntrouvable('Festival introuvable');
        const tablesPrises = (await ecriture.listerZonesOccupees([id])).reduce(
          (n, z) => n + z.tables_prises,
          0,
        );

        if (tablesPrises > 0) {
          if (donnees.tailleTableM2 !== actuel.taille_table_m2) {
            throw new ErreurConflit(
              'TAILLE_TABLE_VERROUILLEE',
              'Des réservations ont déjà des tables : la taille d’une table ne peut plus changer',
              { tablesReservees: tablesPrises, tailleTableM2: actuel.taille_table_m2 },
            );
          }
          const surfaceMinimaleM2 = Math.ceil(tablesPrises * actuel.taille_table_m2 - 1e-9);
          if (donnees.surfaceTotaleM2 < surfaceMinimaleM2) {
            throw new ErreurConflit(
              'SURFACE_INSUFFISANTE',
              `Les réservations occupent déjà ${surfaceMinimaleM2} m² : la surface ne peut pas être plus petite`,
              { surfaceMinimaleM2, tablesReservees: tablesPrises },
            );
          }
        }

        const festival = await ecriture.modifier(id, donnees);
        if (!festival) throw new ErreurIntrouvable('Festival introuvable');
        const zones = (await ecriture.listerZonesOccupees([id])).map(versZonePublique);
        return versFestivalDetaille(festival, zones);
      });
    },

    /**
     * Supprime un festival et ses zones (BF1, administrateur). Refusé dès qu'une réservation existe,
     * quel que soit son statut (annexe G) : un dossier porte l'historique du suivi, parfois une facture.
     * Le festival est verrouillé pendant la vérification (ADR-008) : aucune réservation ne s'ajoute entre-temps.
     */
    async supprimer(id: number): Promise<void> {
      await transaction(async (client) => {
        const ecriture = creerFestivalDepot(client);
        if (!(await ecriture.verrouillerFestival(id)))
          throw new ErreurIntrouvable('Festival introuvable');
        const nbReservations = await ecriture.compterReservations(id);
        if (nbReservations > 0) {
          throw new ErreurConflit(
            'FESTIVAL_RESERVE',
            'Ce festival a des dossiers de réservation : il ne peut pas être supprimé',
            { nbReservations },
          );
        }
        await ecriture.supprimerZonesPlan(id);
        await ecriture.supprimer(id);
      });
    },

    /**
     * Zones tarifaires d'un festival. Le visiteur n'en voit que la forme publique (ADR-002) ;
     * un compte connecté voit aussi les prix et la remise (annexe G).
     * Festival archivé : introuvable pour le visiteur, comme dans la liste.
     */
    async listerZones(
      festivalId: number,
      connecte: boolean,
    ): Promise<ZonePublique[] | ZoneTarifaire[]> {
      const festival = await depot.trouverParId(festivalId);
      if (!festival || (festival.est_archive && !connecte))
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
     * Modifie une zone tarifaire (administrateur ; annexe G). Sa capacité ne descend pas sous
     * les tables déjà prises par des réservations actives (règle « Tables restantes »).
     * Les factures déjà émises ne changent pas : leurs lignes sont figées (ADR-003).
     * Verrous : festival puis zone (ADR-008), pour qu'une réservation ne s'ajoute pas pendant la vérification.
     */
    async modifierZone(
      festivalId: number,
      zoneId: number,
      zone: NouvelleZone,
    ): Promise<ZoneTarifaire> {
      return transaction(async (client) => {
        const ecriture = creerFestivalDepot(client);
        if (!(await ecriture.verrouillerFestival(festivalId)))
          throw new ErreurIntrouvable('Festival introuvable');
        if (!(await ecriture.verrouillerZone(festivalId, zoneId)))
          throw new ErreurIntrouvable('Zone tarifaire introuvable');

        const avant = (await ecriture.listerZonesDetaillees(festivalId)).find(
          (z) => z.id === zoneId,
        )!;
        if (zone.capacite < avant.tables_prises) {
          throw new ErreurConflit(
            'CAPACITE_INSUFFISANTE',
            `Des réservations ont déjà ${avant.tables_prises} tables dans cette zone : la capacité ne peut pas être plus petite`,
            { tablesReservees: avant.tables_prises },
          );
        }
        await ecriture.modifierZone(zoneId, avecPrixM2(zone));
        const apres = (await ecriture.listerZonesDetaillees(festivalId)).find(
          (z) => z.id === zoneId,
        )!;
        return versZoneTarifaire(apres);
      });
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
