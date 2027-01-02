import type { Executeur } from '../db/pool.js';
import type {
  JeuFestival,
  RechercheJeuxFestival,
  TriJeuFestival,
} from '../types/festival-jeu.types.js';
import { STATUTS_SANS_TABLES } from './festival.depot.js';

/**
 * Colonne SQL de chaque tri : liste fermée, jamais une valeur reçue.
 * Les valeurs absentes (auteur, zone) restent à la fin dans les deux sens.
 */
const COLONNE_TRI: Record<TriJeuFestival, string> = {
  nom: 'lower(j.nom)',
  auteur: 'lower(j.auteurs)',
  editeur: 'lower(s.nom)',
  zone: 'lower(z.nom)',
};

/** Jeux des réservations validées et encore actives du festival $1 (ADR-002, ADR-009). */
const SOURCE = `
  FROM reservation_jeu rj
  JOIN v_reservation_statut r ON r.id = rj.reservation_id
  JOIN jeu j ON j.id = rj.jeu_id
  JOIN structure s ON s.id = j.editeur_id
  LEFT JOIN zone_plan z ON z.id = rj.zone_plan_id
 WHERE r.festival_id = $1
   AND r.validee_le IS NOT NULL
   AND r.statut_effectif <> ALL ($2::text[])`;

interface LigneJeuFestival {
  id: number;
  jeu_id: number;
  nom: string;
  auteurs: string | null;
  editeur_id: number;
  editeur_nom: string;
  zone_id: number | null;
  zone_nom: string | null;
}

function versJeuFestival(l: LigneJeuFestival): JeuFestival {
  return {
    id: l.id,
    jeuId: l.jeu_id,
    nom: l.nom,
    auteurs: l.auteurs,
    editeur: { id: l.editeur_id, nom: l.editeur_nom },
    zonePlan: l.zone_id === null ? null : { id: l.zone_id, nom: l.zone_nom! },
  };
}

/** Seule couche qui contient du SQL (ADR-005). Requêtes paramétrées uniquement. */
export function creerFestivalJeuDepot(db: Executeur) {
  return {
    async compterParFestival(festivalId: number): Promise<number> {
      const res = await db.query<{ total: number }>(`SELECT count(*)::int AS total ${SOURCE}`, [
        festivalId,
        [...STATUTS_SANS_TABLES],
      ]);
      return res.rows[0]!.total;
    },

    async listerParFestival(festivalId: number, r: RechercheJeuxFestival): Promise<JeuFestival[]> {
      const ordre = `${COLONNE_TRI[r.tri]} ${r.croissant ? 'ASC' : 'DESC'} NULLS LAST`;
      const res = await db.query<LigneJeuFestival>(
        `SELECT rj.id, j.id AS jeu_id, j.nom, j.auteurs,
                s.id AS editeur_id, s.nom AS editeur_nom,
                z.id AS zone_id, z.nom AS zone_nom
         ${SOURCE}
         ORDER BY ${ordre}, lower(j.nom), rj.id
         LIMIT $3 OFFSET $4`,
        [festivalId, [...STATUTS_SANS_TABLES], r.taille, (r.page - 1) * r.taille],
      );
      return res.rows.map(versJeuFestival);
    },
  };
}

export type FestivalJeuDepot = ReturnType<typeof creerFestivalJeuDepot>;