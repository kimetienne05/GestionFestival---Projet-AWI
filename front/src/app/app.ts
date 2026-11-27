import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NOMS_NIVEAUX } from './core/models/api.types';
import { SessionService } from './core/services/session.service';
import {FestivalService} from './features/festivals/festival.service'

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
})
export class App {
  protected readonly session = inject(SessionService);
  protected readonly nomsNiveaux = NOMS_NIVEAUX;
  private readonly routeur = inject(Router);

  protected readonly festivals = inject(FestivalService);

  deconnecter(): void {
    this.session.deconnecter().subscribe(() => void this.routeur.navigateByUrl('/festivals'));
  }
}
