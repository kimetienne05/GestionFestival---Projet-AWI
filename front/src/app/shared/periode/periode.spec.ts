import { Festival } from '../../core/models/api.types';
import { aujourdhui, periodeDe, pourVisiteur } from './periode';

function festival(id: number, dateDebut: string, dateFin: string, estArchive = false): Festival {
  return { id, nom: `F${id}`, lieu: 'M', dateDebut, dateFin, creeLe: '', estArchive, zones: [] };
}

describe('Période d’un festival', () => {
  it('compte le premier et le dernier jour comme « en cours »', () => {
    const f = { dateDebut: '2027-03-12', dateFin: '2027-03-14' };
    expect(periodeDe(f, '2027-03-11')).toBe('a-venir');
    expect(periodeDe(f, '2027-03-12')).toBe('en-cours');
    expect(periodeDe(f, '2027-03-14')).toBe('en-cours');
    expect(periodeDe(f, '2027-03-15')).toBe('termine');
  });

  it('écrit la date du jour à l’heure locale', () => {
    expect(aujourdhui(new Date(2027, 0, 5, 0, 30))).toBe('2027-01-05');
  });

  it('montre au visiteur le plus proche d’abord, les terminés à la fin, jamais les archivés', () => {
    const liste = [
      festival(1, '2027-09-01', '2027-09-02'),
      festival(2, '2026-01-10', '2026-01-11'),
      festival(3, '2027-03-12', '2027-03-14'),
      festival(4, '2026-10-17', '2026-10-17'),
      festival(5, '2027-02-01', '2027-02-02', true),
    ];
    expect(pourVisiteur(liste, '2026-12-29').map((f) => f.id)).toEqual([3, 1, 4, 2]);
  });
});
