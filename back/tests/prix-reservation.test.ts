/** Calcul du prix d'une réservation (règle « Prix » du besoin), sans base de données. */
import { describe, expect, it } from 'vitest';
import { calculerPrix, type ZoneAPayer } from '../src/services/prix-reservation.service.js';

const HALL: ZoneAPayer = {
  zoneId: 4,
  nom: 'Grand hall',
  nbTables: 3,
  prixTable: '120.00',
  remisePrecommandePct: '10.00',
  dateLimiteRemise: '2026-12-31',
};
const MEZZANINE: ZoneAPayer = {
  zoneId: 5,
  nom: 'Mezzanine',
  nbTables: 2,
  prixTable: '150.00',
  remisePrecommandePct: '0.00',
  dateLimiteRemise: null,
};

describe('calculerPrix', () => {
  it('additionne les zones et applique la précommande zone par zone', () => {
    expect(calculerPrix([HALL, MEZZANINE], '2026-12-01', true)).toEqual({
      lignes: [
        { zoneId: 4, nom: 'Grand hall', nbTables: 3, prixUnitaire: '108.00', montant: '324.00' },
        { zoneId: 5, nom: 'Mezzanine', nbTables: 2, prixUnitaire: '150.00', montant: '300.00' },
      ],
      tables: '624.00',
      repas: '0.00',
      remise: '0.00',
      total: '624.00',
    });
  });

  it.each([
    ['le jour de la date limite', '2026-12-31', HALL, '324.00'],
    ['le lendemain', '2027-01-01', HALL, '360.00'],
    ['sans date de réservation', null, HALL, '360.00'],
    ['zone sans date limite', '2026-12-01', { ...HALL, dateLimiteRemise: null }, '360.00'],
  ])('précommande : %s', (_cas, reserveeLe, zone, total) => {
    expect(calculerPrix([zone], reserveeLe, true).total).toBe(total);
  });

  it.each([
    ['1 table offerte : la moins chère', { tablesOffertes: 1, remiseMontant: '0' }, '120.00'],
    ['4 tables offertes, sur 2 zones', { tablesOffertes: 4, remiseMontant: '0' }, '510.00'],
    ['montant sur le total', { tablesOffertes: 0, remiseMontant: '50.50' }, '50.50'],
    ['jamais plus que le prix', { tablesOffertes: 0, remiseMontant: '999' }, '660.00'],
  ])('remise : %s, sans la précommande', (_cas, remises, remise) => {
    // Prix sans précommande : 3 × 120 + 2 × 150 = 660 €.
    const prix = calculerPrix([MEZZANINE, HALL], '2026-12-01', true, remises);
    expect(prix).toMatchObject({ tables: '660.00', remise });
    expect(Number(prix.total)).toBe(660 - Number(remise));
  });

  it('une petite remise ne fait jamais monter le prix : la précommande est gardée', () => {
    const remise = { tablesOffertes: 0, remiseMontant: '10' };
    // 360 - 10 = 350 €, mais la précommande est à 324 €.
    expect(calculerPrix([HALL], '2026-12-01', true, remise)).toMatchObject({
      tables: '324.00',
      remise: '0.00',
      total: '324.00',
    });
  });

  it('arrondit au centime le prix d’une table, sans erreur de flottant', () => {
    const zone = { ...HALL, nbTables: 3, prixTable: '0.35', remisePrecommandePct: '12.50' };
    // 0,35 € - 12,5 % = 0,30625 €, arrondi à 0,31 € ; puis 3 tables.
    expect(calculerPrix([zone], '2026-12-01', true)).toMatchObject({
      lignes: [{ prixUnitaire: '0.31', montant: '0.93' }],
      total: '0.93',
    });
  });

  it('vaut 0 pour une réservation non facturable ou sans table', () => {
    const association = calculerPrix([HALL], null, false);
    expect(association.total).toBe('0.00');
    expect(association.lignes[0]).toMatchObject({ nbTables: 3, montant: '0.00' });
    expect(calculerPrix([], null, true)).toMatchObject({ lignes: [], total: '0.00' });
  });
});
