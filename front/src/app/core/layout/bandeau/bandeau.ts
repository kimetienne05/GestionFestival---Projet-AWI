import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { NOMS_NIVEAUX } from '../../models/api.types';
import { entreesVisibles } from '../../navigation/navigation';
import { SessionService } from '../../services/session.service';
import { FestivalCourantService } from '../../../features/festivals/festival-courant.service';
import { FestivalService } from '../../../features/festivals/festival.service';

/**
 * Bandeau de toutes les pages, le même pour tous les rôles :
 * ligne 1 : logo, festival courant (#64), menu du compte ;
 * ligne 2 : les rubriques permises au compte (annexe C), filtrées par la navigation.
 */
@Component({
  selector: 'app-bandeau',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './bandeau.html',
})
export class Bandeau {
  protected readonly session = inject(SessionService);
  protected readonly festivals = inject(FestivalService);
  protected readonly courant = inject(FestivalCourantService);
  private readonly routeur = inject(Router);

  protected readonly nomsNiveaux = NOMS_NIVEAUX;
  protected readonly entrees = computed(() => entreesVisibles(this.session.profil()));
  protected readonly initiale = computed(() =>
    (this.session.profil()?.login ?? '?').charAt(0).toUpperCase(),
  );

  private readonly menuCompte = viewChild<ElementRef<HTMLElement>>('menuCompte');

  constructor() {
    // À la connexion, charger les festivals pour afficher le festival courant dans le bandeau.
    effect(() => {
      if (this.session.estConnecte()) untracked(() => this.festivals.charger());
    });
  }

  /** Change le festival courant ; les pages qui en dépendent suivent le signal. */
  changerFestival(id: string): void {
    this.courant.choisir(Number(id));
  }

  deconnecter(): void {
    this.menuCompte()?.nativeElement.hidePopover();
    this.session.deconnecter().subscribe(() => void this.routeur.navigateByUrl('/festivals'));
  }
}
