import { Component, inject } from '@angular/core';
import { SessionService } from '../../../core/services/session.service';
import { CarteFestival } from '../../../shared/carte-festival/carte-festival';
import { FestivalCourantService } from '../festival-courant.service';
import { FestivalService } from '../festival.service';

/** Première page (UC1, UC2, BF12) : les festivals sous forme de cartes, visibles même sans compte. */

@Component({
  imports: [CarteFestival],
  templateUrl: './liste-festivals.html',
})
export class ListeFestivals {
  protected readonly service = inject(FestivalService);
  protected readonly courant = inject(FestivalCourantService);
  protected readonly session = inject(SessionService);

  constructor() {
    this.service.charger();
  }
}
