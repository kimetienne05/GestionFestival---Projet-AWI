/** Contact à créer ou à modifier (corps de POST et PUT), déjà validé par le contrôleur. */
export interface ContactSaisi {
  nom: string;
  prenom: string | null;
  telMobile: string | null;
  telFixe: string | null;
  fonction: string | null;
  email: string | null;
}

/** Personne à contacter chez une structure (BF5, Q9), telle que renvoyée par l'API. */
export interface Contact extends ContactSaisi {
  id: number;
  structureId: number;
}
