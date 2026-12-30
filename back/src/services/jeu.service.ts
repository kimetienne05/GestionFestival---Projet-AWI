import type { JeuDepot, LigneJeu } from '../depots/jeu.depot.js';
import { ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { Liste } from '../types/festival.types.js';
import type { FiltreJeux, Jeu, JeuSaisi, TypeJeu } from '../types/jeu.types.js';

function versJeu(j: LigneJeu): Jeu {
  return {
    id: j.id,
    nom: j.nom,
    auteurs: j.auteurs,
    editeur: { id: j.editeur_id, nom: j.editeur_nom },
    distributeur:
      j.distributeur_id === null ? null : { id: j.distributeur_id, nom: j.distributeur_nom! },
    type: j.type_jeu_id === null ? null : { id: j.type_jeu_id, libelle: j.type_libelle! },
    ageMin: j.age_min,
    ageMax: j.age_max,
    nbJoueursMin: j.nb_joueurs_min,
    nbJoueursMax: j.nb_joueurs_max,
  };
}

function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

export function creerJeuService(depot: JeuDepot) {
  /** L'éditeur, le distributeur et le type cités doivent exister et avoir le bon rôle (ADR-011). */
  async function verifierReferences(jeu: JeuSaisi): Promise<void> {
    const editeur = await depot.trouverRolesStructure(jeu.editeurId);
    if (!editeur?.est_editeur) throw invalide('« editeurId » doit désigner un éditeur existant');

    if (jeu.distributeurId !== null) {
      const distributeur = await depot.trouverRolesStructure(jeu.distributeurId);
      if (!distributeur?.est_distributeur) {
        throw invalide('« distributeurId » doit désigner un distributeur existant');
      }
    }
    if (jeu.typeJeuId !== null && !(await depot.trouverTypeParId(jeu.typeJeuId))) {
      throw invalide('« typeJeuId » doit désigner un type de jeu existant');
    }
  }

  async function trouver(id: number): Promise<Jeu> {
    const ligne = await depot.trouverParId(id);
    if (!ligne) throw new ErreurIntrouvable('Jeu introuvable');
    return versJeu(ligne);
  }

  return {
    trouver,

    async lister(filtre: FiltreJeux): Promise<Liste<Jeu>> {
      const [lignes, total] = await Promise.all([
        depot.lister(filtre),
        depot.compter(filtre.editeurId),
      ]);
      return { elements: lignes.map(versJeu), total };
    },

    async creer(jeu: JeuSaisi): Promise<Jeu> {
      await verifierReferences(jeu);
      return trouver(await depot.inserer(jeu));
    },

    async modifier(id: number, jeu: JeuSaisi): Promise<Jeu> {
      await trouver(id); // 404 avant de vérifier le contenu
      await verifierReferences(jeu);
      if (!(await depot.modifier(id, jeu))) throw new ErreurIntrouvable('Jeu introuvable');
      return trouver(id);
    },

    async supprimer(id: number): Promise<void> {
      if (!(await depot.supprimer(id))) throw new ErreurIntrouvable('Jeu introuvable');
    },

    listerTypes(): Promise<TypeJeu[]> {
      return depot.listerTypes();
    },
  };
}

export type JeuService = ReturnType<typeof creerJeuService>;
