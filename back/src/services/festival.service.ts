import type { FestivalDepot, LigneFestival, LigneZoneOccupee } from '../depots/festival.depot.js';
import type { FestivalPublic, Liste, Pagination, ZonePublique } from '../types/festival.types.js';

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

/** Règles métier des festivals ; ne connaît rien de HTTP (ADR-005). */
export function creerFestivalService(depot: FestivalDepot) {
  return {
    /** Liste publique des festivals avec les tables disponibles, au total et par zone (BF12, UC2). */
    async listerPublic({ page, taille }: Pagination): Promise<Liste<FestivalPublic>> {
      const [total, festivals] = await Promise.all([depot.compter(), depot.lister(taille, (page - 1) * taille)]);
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
  };
}

export type FestivalService = ReturnType<typeof creerFestivalService>;
