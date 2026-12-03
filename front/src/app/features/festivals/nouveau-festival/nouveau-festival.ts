import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ErreurApi, NouveauFestival, NouvelleZone } from '../../../core/models/api.types';
import { FestivalCourantService } from '../festival-courant.service';
import { FestivalService } from '../festival.service';
import { MONTANT, prixM2ParDefaut, versMontant } from '../montants';

/** La date de fin ne précède pas la date de début (les dates AAAA-MM-JJ se comparent comme du texte). */
function datesDansLOrdre(groupe: AbstractControl): ValidationErrors | null {
  const debut = groupe.get('dateDebut')?.value as string;
  const fin = groupe.get('dateFin')?.value as string;
  return debut && fin && fin < debut ? { datesInversees: true } : null;
}

/** Nombre de zones tarifaires qu'on peut définir à la création (limite de l'API). */
export const ZONES_MAX = 50;

/**
 * Création d'un festival (UC1, administrateur) : à partir de zéro, ou en reprenant le paramétrage
 * d'un festival précédent (règle « Copie d'un festival », Q28). La sécurité est vérifiée par l'API.
 */
@Component({
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './nouveau-festival.html',
})
export class NouveauFestivalPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly routeur = inject(Router);
  protected readonly festivals = inject(FestivalService);
  private readonly courant = inject(FestivalCourantService);

  protected readonly zonesMax = ZONES_MAX;
  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);

  protected readonly formulaire = this.fb.group(
    {
      depart: this.fb.control<'vide' | 'copie'>('vide'),
      copieDe: this.fb.control<number | null>(null),
      nom: ['', [Validators.required, Validators.maxLength(120)]],
      lieu: ['', [Validators.required, Validators.maxLength(120)]],
      dateDebut: ['', Validators.required],
      dateFin: ['', Validators.required],
      surfaceTotaleM2: this.fb.control<number | null>(null, [
        Validators.required,
        Validators.min(1),
      ]),
      tailleTableM2: this.fb.control<number | null>(4, [
        Validators.required,
        Validators.min(0.5),
        Validators.max(99),
      ]),
      // Tous les festivals ne proposent pas de repas aux exposants : sans repas, prixRepas vaut null.
      proposeRepas: this.fb.control(false),
      prixRepas: this.fb.control({ value: '', disabled: true }, [
        Validators.required,
        Validators.pattern(MONTANT),
      ]),
      nombreZones: this.fb.control(1, [
        Validators.required,
        Validators.min(1),
        Validators.max(ZONES_MAX),
        Validators.pattern(/^\d+$/),
      ]),
      zones: this.fb.array([this.zoneAvecPrixM2Auto()]),
    },
    { validators: datesDansLOrdre },
  );

  /** Valeurs du formulaire en signal, pour les calculs affichés. */
  private readonly valeurs = toSignal(this.formulaire.valueChanges, {
    initialValue: this.formulaire.getRawValue(),
  });

  protected readonly copie = computed(() => this.valeurs().depart === 'copie');

  /** Le festival propose-t-il des repas ? Affiche le champ du prix. */
  protected readonly repas = computed(() => !!this.valeurs().proposeRepas);

  /** Somme des capacités des zones saisies. */
  protected readonly capaciteTotale = computed(() =>
    (this.valeurs().zones ?? []).reduce((total, z) => total + (Number(z?.capacite) || 0), 0),
  );

  /** Tables que la surface permet au plus, pour comparaison (Q25, à confirmer avec le client). */
  protected readonly tablesSelonSurface = computed(() => {
    const surface = Number(this.valeurs().surfaceTotaleM2);
    const taille = Number(this.valeurs().tailleTableM2);
    return surface > 0 && taille > 0 ? Math.floor(surface / taille) : null;
  });

  constructor() {
    // La liste des festivals sert de choix pour la copie.
    if (this.festivals.festivals().length === 0) this.festivals.charger();
    this.formulaire.controls.depart.valueChanges.subscribe((depart) =>
      this.appliquerDepart(depart),
    );
    this.formulaire.controls.proposeRepas.valueChanges.subscribe(() => this.appliquerRepas());
    // Le nombre de zones saisi fait apparaître (ou retire) autant de blocs de zone en dessous.
    this.formulaire.controls.nombreZones.valueChanges.subscribe((n) => this.ajusterZones(n));
  }

  get zones(): FormArray<FormGroup> {
    return this.formulaire.controls.zones as unknown as FormArray<FormGroup>;
  }

  protected nouvelleZone() {
    return this.fb.group({
      nom: ['', [Validators.required, Validators.maxLength(40)]],
      capacite: this.fb.control<number | null>(null, [
        Validators.required,
        Validators.min(1),
        Validators.pattern(/^\d+$/),
      ]),
      prixTable: ['', [Validators.required, Validators.pattern(MONTANT)]],
      prixM2: ['', [Validators.required, Validators.pattern(MONTANT)]],
      remisePrecommandePct: this.fb.control<number | null>(0, [
        Validators.min(0),
        Validators.max(100),
      ]),
      dateLimiteRemise: [''],
    });
  }

  /**
   * Crée le groupe d'une zone ; tant que l'utilisateur n'a pas modifié le prix au m² lui-même,
   * il suit le prix de la table (prix de la table / 4,5).
   */
  private zoneAvecPrixM2Auto() {
    const zone = this.nouvelleZone();
    const { prixTable, prixM2 } = zone.controls;
    prixTable.valueChanges.subscribe((prix) => {
      // Ignoré pendant une désactivation (mode copie) : setValue ré-évaluerait le groupe.
      if (!prixM2.dirty && prixTable.enabled) prixM2.setValue(prixM2ParDefaut(prix));
    });
    return zone;
  }

  ajouterZone(): void {
    if (this.formulaire.controls.zones.length >= ZONES_MAX) return;
    this.formulaire.controls.zones.push(this.zoneAvecPrixM2Auto());
    this.synchroniserNombre();
  }

  retirerZone(rang: number): void {
    if (this.formulaire.controls.zones.length > 1) this.formulaire.controls.zones.removeAt(rang);
    this.synchroniserNombre();
  }

  /** Ajoute ou retire des zones en fin de liste pour en avoir `n` ; les zones déjà saisies sont gardées. */
  private ajusterZones(n: number | null): void {
    const voulu = Number(n);
    if (!Number.isInteger(voulu) || voulu < 1 || voulu > ZONES_MAX) return;
    const zones = this.formulaire.controls.zones;
    while (zones.length < voulu) zones.push(this.zoneAvecPrixM2Auto());
    while (zones.length > voulu) zones.removeAt(zones.length - 1);
  }

  /** Après un ajout ou un retrait par bouton, le champ « nombre de zones » suit. */
  private synchroniserNombre(): void {
    this.formulaire.controls.nombreZones.setValue(this.formulaire.controls.zones.length, {
      emitEvent: false,
    });
  }

  /** Le prix du repas n'est demandé que si le festival propose des repas. */
  private appliquerRepas(): void {
    const c = this.formulaire.controls;
    if (c.proposeRepas.value && c.proposeRepas.enabled) c.prixRepas.enable();
    else c.prixRepas.disable();
  }

  /** En copie, les paramètres et les zones viennent du festival source : leurs champs sont désactivés. */
  private appliquerDepart(depart: 'vide' | 'copie'): void {
    const c = this.formulaire.controls;
    const parametres = [c.surfaceTotaleM2, c.tailleTableM2, c.proposeRepas, c.nombreZones, c.zones];
    if (depart === 'copie') {
      parametres.forEach((ctrl) => ctrl.disable());
      c.copieDe.setValidators(Validators.required);
    } else {
      parametres.forEach((ctrl) => ctrl.enable());
      c.copieDe.clearValidators();
    }
    c.copieDe.updateValueAndValidity();
    this.appliquerRepas();
  }

  /** Un champ touché et invalide : affiche son message. */
  protected invalide(chemin: string, groupe: AbstractControl = this.formulaire): boolean {
    const ctrl = groupe.get(chemin);
    return !!ctrl && ctrl.enabled && ctrl.invalid && ctrl.touched;
  }

  creer(): void {
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      this.erreur.set('Certains champs sont à corriger.');
      return;
    }
    this.envoi.set(true);
    this.erreur.set(null);

    this.festivals.creer(this.versRequete()).subscribe({
      next: (festival) => {
        this.courant.choisir(festival.id); // le nouveau festival devient le festival courant
        void this.routeur.navigateByUrl('/festivals');
      },
      error: (reponse: HttpErrorResponse) => {
        this.envoi.set(false);
        this.erreur.set(this.messagePour(reponse));
      },
    });
  }

  /** Corps de POST /festivals, au format de l'API. */
  private versRequete(): NouveauFestival {
    const v = this.formulaire.getRawValue();
    const commun = {
      nom: v.nom.trim(),
      lieu: v.lieu.trim(),
      dateDebut: v.dateDebut,
      dateFin: v.dateFin,
    };
    if (v.depart === 'copie') return { ...commun, copieDe: Number(v.copieDe) };
    return {
      ...commun,
      surfaceTotaleM2: Number(v.surfaceTotaleM2),
      tailleTableM2: Number(v.tailleTableM2),
      prixRepas: v.proposeRepas ? versMontant(v.prixRepas) : null,
      zones: v.zones.map((z): NouvelleZone => ({
        nom: String(z['nom']).trim(),
        capacite: Number(z['capacite']),
        prixTable: versMontant(String(z['prixTable'])),
        prixM2: versMontant(String(z['prixM2'])),
        remisePrecommandePct: Number(z['remisePrecommandePct'] ?? 0),
        dateLimiteRemise: z['dateLimiteRemise'] ? String(z['dateLimiteRemise']) : null,
      })),
    };
  }

  private messagePour(reponse: HttpErrorResponse): string {
    if (reponse.status === 0)
      return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
    const corps = reponse.error as ErreurApi | null;
    if (corps?.code === 'NOM_DEJA_UTILISE')
      return 'Un festival porte déjà ce nom : choisissez-en un autre.';
    if (reponse.status === 403) return 'Seul un administrateur peut créer un festival.';
    if (reponse.status === 404) return 'Le festival à reprendre n’existe plus.';
    if (reponse.status === 400 && corps?.message) return corps.message;
    return 'La création a échoué. Réessayez dans quelques instants.';
  }
}
