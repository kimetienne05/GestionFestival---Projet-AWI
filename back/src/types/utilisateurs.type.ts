import type {
  Niveau,
  UtilisateurConnecte
} from './auth.types.js';

export interface Utilisateur extends UtilisateurConnecte {
  actif: boolean;
}

export interface CreationUtilisateur {
  login: string;
  motDePasse: string;
  niveau: Niveau;
  estTresorier: boolean;
}

export interface ModificationUtilisateur {
  login: string;
  niveau: Niveau;
  estTresorier: boolean;
}