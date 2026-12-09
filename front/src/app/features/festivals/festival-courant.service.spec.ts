import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Festival } from '../../core/models/api.types';
import { FestivalCourantService } from './festival-courant.service';
import { FestivalService } from './festival.service';

function festival(id: number, creeLe: string): Festival {
  return {
    id,
    nom: `F${id}`,
    lieu: 'M',
    dateDebut: '2027-01-01',
    dateFin: '2027-01-02',
    creeLe,
    estArchive: false,
    zones: [],
  };
}

describe('FestivalCourantService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(FestivalService).charger();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/festivals')
      .flush({
        elements: [festival(1, '2025-01-01T00:00:00Z'), festival(2, '2026-06-01T00:00:00Z')],
        total: 2,
      });
  });

  it('prend par défaut le dernier festival créé', () => {
    expect(TestBed.inject(FestivalCourantService).festivalCourant()?.id).toBe(2);
  });

  it('retient le festival choisi', () => {
    const service = TestBed.inject(FestivalCourantService);
    service.choisir(1);
    expect(service.festivalCourant()?.id).toBe(1);
    expect(localStorage.getItem('festival-courant')).toBe('1');
  });
});
