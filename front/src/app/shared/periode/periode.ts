import { Festival } from '../../core/models/api.types';

export type Periode = 'a-venir' | 'en-cours' | 'termine';

/** Date du jour AAAA-MM-JJ, à l'heure locale : se compare directement aux dates de l'API. */
export function aujourdhui(maintenant = new Date()): string {
  const deuxChiffres = (n: number) => String(n).padStart(2, '0');
  return [
    maintenant.getFullYear(),
    deuxChiffres(maintenant.getMonth() + 1),
    deuxChiffres(maintenant.getDate()),
  ].join('-');
}

/** Situe un festival par rapport à aujourd'hui ; le dernier jour, il est encore en cours. */
export function periodeDe(
  festival: Pick<Festival, 'dateDebut' | 'dateFin'>,
  jour = aujourdhui(),
): Periode {
  if (festival.dateFin < jour) return 'termine';
  return festival.dateDebut > jour ? 'a-venir' : 'en-cours';
}

/**
 * Festivals montrés au visiteur : jamais les archivés (l'API ne les lui envoie pas, mais ils peuvent
 * rester en mémoire juste après une déconnexion). Le plus proche d'abord, les terminés à la fin.
 */
export function pourVisiteur(festivals: readonly Festival[], jour = aujourdhui()): Festival[] {
  const visibles = festivals.filter((f) => !f.estArchive);
  const termines = visibles.filter((f) => periodeDe(f, jour) === 'termine');
  const prochains = visibles.filter((f) => periodeDe(f, jour) !== 'termine');
  return [
    ...prochains.sort((a, b) => a.dateDebut.localeCompare(b.dateDebut)),
    ...termines.sort((a, b) => b.dateDebut.localeCompare(a.dateDebut)),
  ];
}
