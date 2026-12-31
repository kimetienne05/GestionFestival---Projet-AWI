import type { ContactDepot, LigneContact } from '../depots/contact.depot.js';
import { ErreurIntrouvable } from '../erreurs.js';
import type { Contact, ContactSaisi } from '../types/contact.types.js';

function versContact(l: LigneContact): Contact {
  return {
    id: l.id,
    structureId: l.structure_id,
    nom: l.nom,
    prenom: l.prenom,
    telMobile: l.tel_mobile,
    telFixe: l.tel_fixe,
    fonction: l.fonction,
    email: l.email,
  };
}

/** Contacts d'une structure (BF5, UC4). Un contact n'est accessible que par sa propre structure. */
export function creerContactService(depot: ContactDepot) {
  return {
    async lister(structureId: number): Promise<Contact[]> {
      if (!(await depot.structureExiste(structureId))) {
        throw new ErreurIntrouvable('Structure introuvable');
      }
      return (await depot.listerParStructure(structureId)).map(versContact);
    },

    async ajouter(structureId: number, contact: ContactSaisi): Promise<Contact> {
      const ligne = await depot.creer(structureId, contact);
      if (!ligne) throw new ErreurIntrouvable('Structure introuvable');
      return versContact(ligne);
    },

    async modifier(
      structureId: number,
      contactId: number,
      contact: ContactSaisi,
    ): Promise<Contact> {
      const ligne = await depot.modifier(structureId, contactId, contact);
      if (!ligne) throw new ErreurIntrouvable('Contact introuvable');
      return versContact(ligne);
    },

    async supprimer(structureId: number, contactId: number): Promise<void> {
      if (!(await depot.supprimer(structureId, contactId))) {
        throw new ErreurIntrouvable('Contact introuvable');
      }
    },
  };
}

export type ContactService = ReturnType<typeof creerContactService>;
