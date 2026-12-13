import { Profil } from '../models/api.types';
import { entreesVisibles } from './navigation';

const compte = (niveau: Profil['niveau'], tresorier = false): Profil => ({
  id: 1,
  login: 'x',
  niveau,
  tresorier,
});
const libelles = (profil: Profil | null) => entreesVisibles(profil).map((e) => e.libelle);

describe('entreesVisibles (annexe C du DAT)', () => {
  it('le visiteur ne voit que les festivals', () => {
    expect(libelles(null)).toEqual(['Festivals']);
  });

  it('l’administrateur voit toutes les rubriques', () => {
    expect(libelles(compte(5))).toEqual([
      'Festivals',
      'Suivi des exposants',
      'Réservations',
      'Structures',
      'Jeux',
      'Plan',
      'Facturation',
      'Comptes',
    ]);
  });

  it('le membre ne voit ni le suivi, ni la facturation, ni les comptes', () => {
    expect(libelles(compte(1))).toEqual([
      'Festivals',
      'Réservations',
      'Structures',
      'Jeux',
      'Plan',
    ]);
  });

  it('l’indicateur trésorier ouvre la facturation et le suivi, quel que soit le niveau (ADR-013)', () => {
    expect(libelles(compte(1, true))).toContain('Facturation');
    expect(libelles(compte(1, true))).toContain('Suivi des exposants');
    expect(libelles(compte(1, true))).not.toContain('Comptes');
  });
});
