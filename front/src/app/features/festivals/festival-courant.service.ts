import { Injectable, computed, inject, signal } from '@angular/core';
import { FestivalService } from './festival.service';

const CLE_STOCKAGE = 'festival-courant';

/**
 * Festival sur lequel l'utilisateur travaille (BF1, UC1) : par défaut le dernier créé.
 * Le choix est propre à ce navigateur [à confirmer avec le client : choix personnel ou commun].
 */


@Injectable({ providedIn: 'root' })
export class FestivalCourantService {
  private readonly festivals = inject(FestivalService).festivals;
  private readonly _idChoisi = signal<number | null>(lireChoix());

  /** Le festival choisi s'il existe encore, sinon le dernier créé. */
  readonly festivalCourant = computed(() => {
    const liste = this.festivals();
    const choisi = liste.find((f) => f.id === this._idChoisi());
    if (choisi) return choisi;
    return [...liste].sort((a, b) => b.creeLe.localeCompare(a.creeLe))[0] ?? null;
  });

  choisir(id: number): void {
    this._idChoisi.set(id);
    try {
      localStorage.setItem(CLE_STOCKAGE, String(id));
    } catch {
      // stockage indisponible (navigation privée…) : le choix vaut pour la session en cours
    }
  }
}

function lireChoix(): number | null {
  try {
    const valeur = localStorage.getItem(CLE_STOCKAGE);
    return valeur ? Number(valeur) : null;
  } catch {
    return null;
  }
}
