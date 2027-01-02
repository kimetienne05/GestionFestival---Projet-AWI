import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Festival, Niveau, ReservationComplete } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { FestivalCourantService } from '../../festivals/festival-courant.service';
import { ListeReservations } from './liste-reservations';

const URL = '/api/v1/reservations';

function reservation(
  id: number,
  nom: string,
  champs: Partial<ReservationComplete> = {},
): ReservationComplete {
  return {
    id,
    festivalId: 3,
    exposant: { id, nom },
    statut: 'present',
    aRembourser: false,
    zones: [{ zoneId: 1, nom: 'Grand hall', nbTables: 2 }],
    prix: { total: '240.00' },
    ...champs,
  };
}

const COMPLETES = [
  reservation(8, 'Zoé Jeux', { statut: 'annulee', aRembourser: true }),
  reservation(5, 'Alpha'),
];
const PUBLIQUES = [
  {
    id: 5,
    festivalId: 3,
    exposant: { id: 5, nom: 'Alpha' },
    zones: [{ zoneId: 1, nom: 'Grand hall', nbTables: 2 }],
  },
];

async function creerPage(niveau: Niveau, tresorier = false, elements: object[] = COMPLETES) {
  const festivalCourant = signal({ id: 3, nom: 'Festival du Jeu 2027' } as Festival);
  TestBed.configureTestingModule({
    imports: [ListeReservations],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: FestivalCourantService, useValue: { festivalCourant } },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'x', niveau, tresorier });
  const fixture = TestBed.createComponent(ListeReservations);
  const element = fixture.nativeElement as HTMLElement;
  /** Répond à la prochaine requête de liste et renvoie ses paramètres. */
  const repondre = async (liste: object[] = elements) => {
    fixture.detectChanges();
    const requete = http.expectOne((r) => r.method === 'GET' && r.url === URL);
    requete.flush({ elements: liste, total: liste.length });
    await fixture.whenStable();
    fixture.detectChanges();
    return requete.request.params;
  };
  const params = await repondre();
  const boutons = () => [...element.querySelectorAll<HTMLButtonElement>('.bouton-annuler')];
  const boutonRembourser = () =>
    element.querySelector<HTMLButtonElement>('[aria-label^="Noter le remboursement"]');
  const texte = () => (element.textContent ?? '').replace(/\s+/g, ' ');
  return {
    fixture,
    element,
    http,
    params,
    repondre,
    boutons,
    boutonRembourser,
    texte,
    festivalCourant,
  };
}

describe('ListeReservations', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.inject(HttpTestingController).verify();
  });

  it('demande les réservations du festival courant, et de nouveau s’il change', async () => {
    const { params, repondre, festivalCourant, texte } = await creerPage(4);
    expect(params.get('festival')).toBe('3');
    expect(params.get('tri')).toBe('exposant');
    festivalCourant.set({ id: 2, nom: 'Nuit du Jeu' } as Festival);
    expect((await repondre([])).get('festival')).toBe('2');
    expect(texte()).toContain('Aucune réservation pour ce festival');
  });

  it.each([
    ['commercial', 4, false],
    ['trésorier', 1, true],
  ] as const)(
    '%s : voit l’étiquette « À rembourser », en tête',
    async (_role, niveau, tresorier) => {
      const { element } = await creerPage(niveau, tresorier);
      const lignes = [...element.querySelectorAll('tbody tr')].map((l) => l.textContent);
      expect(lignes[0]).toContain('À rembourser');
      expect(lignes[0]).toContain('Annulée');
      expect(lignes[1]).not.toContain('À rembourser');
    },
  );

  it('le bouton « Annuler » est réservé au commercial, et absent d’une réservation annulée', async () => {
    const { boutons } = await creerPage(4);
    expect(boutons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Annuler la réservation de Alpha',
    ]);
  });

  it('le trésorier n’a pas de bouton « Annuler »', async () => {
    expect((await creerPage(1, true)).boutons()).toHaveLength(0);
  });

  it('forme publique : ni statut, ni prix, ni étiquette, ni bouton', async () => {
    const { element, texte, boutons } = await creerPage(3, false, PUBLIQUES);
    expect([...element.querySelectorAll('thead th')]).toHaveLength(2);
    expect(element.querySelectorAll('tbody td')).toHaveLength(1);
    expect(texte()).not.toMatch(/Statut|Prix|€|rembourser/);
    expect(boutons()).toHaveLength(0);
  });

  it('n’envoie rien si la confirmation est refusée', async () => {
    const question = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { boutons, http } = await creerPage(4);
    boutons()[0]!.click();
    expect(question.mock.calls[0]![0]).toContain('Alpha');
    http.expectNone((r) => r.method === 'PATCH');
  });

  it('annule, annonce l’avoir et le remboursement, puis recharge la liste', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { boutons, http, repondre, texte, fixture } = await creerPage(4);
    boutons()[0]!.click();
    fixture.detectChanges();
    expect(boutons()[0]!.disabled).toBe(true);
    const annulee = reservation(5, 'Alpha', { statut: 'annulee', aRembourser: true });
    http.expectOne({ method: 'PATCH', url: `${URL}/5/annulation` }).flush({
      reservation: annulee,
      annulations: [{ facture: { numero: 'F-000001' }, avoir: { numero: 'A-000002' } }],
    });
    await repondre([annulee]);
    expect(texte()).toContain('La réservation de « Alpha » est annulée.');
    expect(texte()).toContain('Facture F-000001 annulée par l’avoir A-000002.');
    expect(texte()).toContain('Le trésorier doit rembourser l’exposant.');
    expect(boutons()).toHaveLength(0);
  });

  it('affiche le message de l’API si elle est déjà annulée (409), et recharge', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { boutons, http, repondre, texte } = await creerPage(4);
    boutons()[0]!.click();
    http
      .expectOne({ method: 'PATCH', url: `${URL}/5/annulation` })
      .flush(
        { code: 'RESERVATION_DEJA_ANNULEE', message: 'Cette réservation est déjà annulée' },
        { status: 409, statusText: 'Conflict' },
      );
    await repondre([]);
    expect(texte()).toContain('Cette réservation est déjà annulée');
  });

  describe('remboursement', () => {
    const facture = (id: number, statut: string, type = 'facture') => ({
      id,
      type,
      numero: `${type === 'avoir' ? 'A' : 'F'}-00000${id}`,
      statut,
    });
    const A_RENDRE = {
      elements: [facture(1, 'a_rembourser'), facture(2, 'emise', 'avoir')],
      total: 2,
      resteAPayer: '-100.00',
    };

    it('le bouton est réservé au trésorier, sur les réservations à rembourser', async () => {
      const { boutonRembourser, element } = await creerPage(1, true);
      expect(boutonRembourser()?.getAttribute('aria-label')).toBe(
        'Noter le remboursement de Zoé Jeux',
      );
      expect(element.querySelectorAll('tbody button')).toHaveLength(1);
    });

    it.each([4, 5] as const)('niveau %i sans l’indicateur trésorier : pas de bouton', async (n) => {
      expect((await creerPage(n)).boutonRembourser()).toBeNull();
    });

    it('confirme le montant à rendre, note le remboursement et recharge la liste', async () => {
      const question = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { boutonRembourser, http, repondre, texte } = await creerPage(1, true);
      boutonRembourser()!.click();
      http.expectOne(`${URL}/8/factures`).flush(A_RENDRE);
      expect(question.mock.calls[0]![0]).toMatch(/Zoé Jeux[^]*100,00\s€[^]*F-000001/);
      http
        .expectOne({ method: 'PATCH', url: '/api/v1/factures/1/remboursement' })
        .flush(facture(1, 'remboursee'));
      await repondre([reservation(8, 'Zoé Jeux', { statut: 'annulee' })]);
      expect(texte()).toContain('Remboursement de « Zoé Jeux » noté (F-000001).');
      expect(boutonRembourser()).toBeNull();
    });

    it('n’annonce pas de montant si une autre facture est en cours, et n’envoie rien si refusé', async () => {
      const question = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const { boutonRembourser, http, fixture } = await creerPage(1, true);
      boutonRembourser()!.click();
      http
        .expectOne(`${URL}/8/factures`)
        .flush({ ...A_RENDRE, elements: [...A_RENDRE.elements, facture(3, 'emise')] });
      expect(question.mock.calls[0]![0]).not.toContain('Montant');
      http.expectNone((r) => r.method === 'PATCH');
      fixture.detectChanges();
      expect(boutonRembourser()!.disabled).toBe(false);
    });

    it('signale une facture déjà remboursée (409) et recharge la liste', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { boutonRembourser, http, repondre, texte } = await creerPage(1, true);
      boutonRembourser()!.click();
      http.expectOne(`${URL}/8/factures`).flush(A_RENDRE);
      http
        .expectOne('/api/v1/factures/1/remboursement')
        .flush(
          { code: 'RIEN_A_REMBOURSER', message: 'La pièce F-000001 n’est pas à rembourser' },
          { status: 409, statusText: 'Conflict' },
        );
      await repondre([]);
      expect(texte()).toContain('La pièce F-000001 n’est pas à rembourser');
    });
  });
});
