import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionService } from '../../../core/services/session.service';
import { CarteFestival } from '../../../shared/carte-festival/carte-festival';
import { FestivalCourantService } from '../festival-courant.service';
import { FestivalService } from '../festival.service';

/**
 * Liste interne des festivals (BF12, UC2) : une carte par festival ; un clic sur une carte
 * en fait le festival courant (#64). Les pages du visiteur sont traitées à part (#65).
 */
@Component({
  imports: [CarteFestival, RouterLink],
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
