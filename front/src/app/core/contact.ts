/**
 * Adresse publique de l'association : le seul endroit à changer.
 * TODO : adresse d'exemple (domaine .example, qui ne reçoit rien) ; la vraie est à demander au client.
 */
export const MAIL_ASSOCIATION = 'contact@festival.example';

/** Lien mailto avec objet et message préremplis ; les retours à la ligne suivent la RFC 6068. */
export function lienMail(objet: string, lignes: readonly string[] = []): string {
  const corps = lignes.length > 0 ? `&body=${encodeURIComponent(lignes.join('\r\n'))}` : '';
  return `mailto:${MAIL_ASSOCIATION}?subject=${encodeURIComponent(objet)}${corps}`;
}
