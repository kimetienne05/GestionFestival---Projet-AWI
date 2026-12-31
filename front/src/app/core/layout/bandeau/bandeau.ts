import { DatePipe } from '@angular/common';
import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { NOMS_NIVEAUX } from '../../models/api.types';
import { entreesVisibles } from '../../navigation/navigation';
import { SessionService } from '../../services/session.service';
import { FestivalCourantService } from '../../../features/festivals/festival-courant.service';
import { FestivalService } from '../../../features/festivals/festival.service';

/** Page d'un festival : /festivals/3, /festivals/3/zones… ; groupes : identifiant, suite de l'adresse. */
const PAGE_FESTIVAL = /^\/festivals\/(\d+)(.*)$/;

/**
 * Bandeau de toutes les pages, le même pour tous les rôles :
 * ligne 1 : logo, festival courant (#64), menu du compte ;
 * ligne 2 : les rubriques permises au compte (annexe C), filtrées par la navigation.
 */
@Component({
  selector: 'app-bandeau',
  imports: [DatePipe, RouterLink, RouterLinkActive],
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

  private readonly adresse = toSignal(
    this.routeur.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.routeur.url },
  );

  private readonly menuCompte = viewChild<ElementRef<HTMLElement>>('menuCompte');
  private readonly menuFestival = viewChild<ElementRef<HTMLElement>>('menuFestival');

  constructor() {
    // À la connexion, charger les festivals pour afficher le festival courant dans le bandeau.
    effect(() => {
      if (this.session.estConnecte()) untracked(() => this.festivals.charger());
    });
    // Ouvrir la page d'un festival (lien, favori) en fait le festival courant : le bandeau et la
    // page parlent toujours du même. Une adresse inconnue ne change pas le choix.
    effect(() => {
      const id = Number(PAGE_FESTIVAL.exec(this.adresse())?.[1]);
      if (this.session.estConnecte() && this.festivals.festivals().some((f) => f.id === id))
        untracked(() => this.courant.choisir(id));
    });
  }

  /**
   * Change le festival courant. Sur la page d'un festival, ouvre la même page pour le nouveau
   * (l'adresse fixe alors le festival courant) ; ailleurs, les écrans suivent le signal.
   */
  changerFestival(id: number): void {
    this.menuFestival()?.nativeElement.hidePopover();
    const page = PAGE_FESTIVAL.exec(this.routeur.url);
    if (page) void this.routeur.navigateByUrl(`/festivals/${id}${page[2]}`);
    else this.courant.choisir(id);
  }

  deconnecter(): void {
    this.menuCompte()?.nativeElement.hidePopover();
    this.session.deconnecter().subscribe(() => void this.routeur.navigateByUrl('/festivals'));
  }
}
