import type { LignePrix, PrixReservation } from '../types/reservation.types.js';

/** Zone réservée, avec ce qu'il faut pour calculer son prix. */
export interface ZoneAPayer {
  zoneId: number;
  nom: string;
  nbTables: number;
  prixTable: string;
  remisePrecommandePct: string;
  dateLimiteRemise: string | null;
}

/** "120.50" donne 12050. Tout se calcule en centimes entiers, sans erreur d'arrondi. */
function enCentimes(montant: string): number {
  return Math.round(Number(montant) * 100);
}

function enMontant(centimes: number): string {
  return (centimes / 100).toFixed(2);
}

/**
 * Prix d'une table en centimes, réduit si l'exposant a réservé au plus tard à la date limite de la
 * zone. Sans date limite, pas de remise : après la copie d'un festival, elle est à ressaisir.
 * Les dates AAAA-MM-JJ se comparent comme des textes.
 */
function prixUnitaire(zone: ZoneAPayer, reserveeLe: string | null): number {
  const prix = enCentimes(zone.prixTable);
  const estPrecommande =
    reserveeLe !== null && zone.dateLimiteRemise !== null && reserveeLe <= zone.dateLimiteRemise;
  if (!estPrecommande) return prix;
  const centiemesDePourcent = Math.round(Number(zone.remisePrecommandePct) * 100);
  return Math.round((prix * (10_000 - centiemesDePourcent)) / 10_000);
}

/**
 * Prix d'une réservation : somme sur les zones de (tables × prix de la table).
 * Les repas (#60) et les remises (#29) s'ajouteront ici ; ils valent 0 en attendant.
 * Une réservation non facturable (l'association) coûte 0.
 */
export function calculerPrix(
  zones: ZoneAPayer[],
  reserveeLe: string | null,
  facturable: boolean,
): PrixReservation {
  let tables = 0;
  const lignes: LignePrix[] = zones.map((zone) => {
    const unitaire = facturable ? prixUnitaire(zone, reserveeLe) : 0;
    const montant = unitaire * zone.nbTables;
    tables += montant;
    return {
      zoneId: zone.zoneId,
      nom: zone.nom,
      nbTables: zone.nbTables,
      prixUnitaire: enMontant(unitaire),
      montant: enMontant(montant),
    };
  });

  return {
    lignes,
    tables: enMontant(tables),
    repas: enMontant(0),
    remise: enMontant(0),
    total: enMontant(tables),
  };
}
