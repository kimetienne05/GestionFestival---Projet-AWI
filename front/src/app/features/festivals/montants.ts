/** Saisie et conversion des montants des festivals (prix de table, prix au m², repas). */

/** Montant saisi : chiffres, avec au plus deux décimales ; la virgule est acceptée (« 12,50 »). */
export const MONTANT = /^\d{1,6}([.,]\d{1,2})?$/;

/** "12,5" devient "12.50" : le format décimal attendu par l'API (DAT, tableau 3). */
export function versMontant(saisie: string): string {
  return Number(saisie.replace(',', '.')).toFixed(2);
}

/**
 * Prix au m² proposé par défaut : prix de la table / 4,5 (notes du client, UC2),
 * calculé en centimes comme l'API. Vide si le prix de la table n'est pas encore valide.
 * [à confirmer avec le client : les notes donnent aussi / 4]
 */
export function prixM2ParDefaut(prixTable: string): string {
  if (!MONTANT.test(prixTable)) return '';
  const centimes = Math.round(Number(prixTable.replace(',', '.')) * 100);
  return (Math.round(centimes / 4.5) / 100).toFixed(2).replace('.', ',');
}
