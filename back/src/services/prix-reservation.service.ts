import type { LignePrix, PrixReservation, Remises } from '../types/reservation.types.js';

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
export function enCentimes(montant: string): number {
  return Math.round(Number(montant) * 100);
}

export function enMontant(centimes: number): string {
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

const SANS_REMISE: Remises = { tablesOffertes: 0, remiseMontant: '0' };

/** Valeur des tables offertes, en centimes : les moins chères de la réservation. */
function valeurTablesOffertes(
  zones: { nbTables: number; unitaire: number }[],
  tablesOffertes: number,
): number {
  let reste = tablesOffertes;
  let valeur = 0;
  for (const z of [...zones].sort((a, b) => a.unitaire - b.unitaire)) {
    const offertes = Math.min(reste, z.nbTables);
    valeur += offertes * z.unitaire;
    reste -= offertes;
  }
  return valeur;
}

/**
 * Prix d'une réservation : somme sur les zones de (tables × prix de la table), moins la remise.
 * Pas de cumul (Q19) : avec une remise du commercial, on garde le moins cher entre cette remise
 * et la précommande. Ajouter une remise ne fait donc jamais monter le prix
 * [à confirmer avec le client : la précommande est-elle aussi exclusive des deux autres ?].
 * Les repas (#60) s'ajouteront ici ; ils valent 0 en attendant.
 * Une réservation non facturable (l'association) coûte 0.
 */
export function calculerPrix(
  zones: ZoneAPayer[],
  reserveeLe: string | null,
  facturable: boolean,
  remises: Remises = SANS_REMISE,
): PrixReservation {
  const precommande = additionner(zones, reserveeLe, facturable, SANS_REMISE);
  const remiseMontant = enCentimes(remises.remiseMontant);
  if (remises.tablesOffertes === 0 && remiseMontant === 0) return precommande;
  const avecRemise = additionner(zones, null, facturable, remises);
  return enCentimes(avecRemise.total) <= enCentimes(precommande.total) ? avecRemise : precommande;
}

/** Calcule un prix avec une seule sorte de remise : la précommande (par la date), ou `remises`. */
function additionner(
  zones: ZoneAPayer[],
  reserveeLe: string | null,
  facturable: boolean,
  remises: Remises,
): PrixReservation {
  const remiseMontant = enCentimes(remises.remiseMontant);
  const unitaires = zones.map((z) => (facturable ? prixUnitaire(z, reserveeLe) : 0));

  let tables = 0;
  const lignes: LignePrix[] = zones.map((zone, rang) => {
    const unitaire = unitaires[rang]!;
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

  const offertes = valeurTablesOffertes(
    zones.map((z, rang) => ({ nbTables: z.nbTables, unitaire: unitaires[rang]! })),
    remises.tablesOffertes,
  );
  // Jamais plus que le prix, même si le prix d'une zone a baissé depuis la saisie de la remise.
  const remise = Math.min(offertes + remiseMontant, tables);

  return {
    lignes,
    tables: enMontant(tables),
    repas: enMontant(0),
    remise: enMontant(remise),
    total: enMontant(tables - remise),
  };
}
