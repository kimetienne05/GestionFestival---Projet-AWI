import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  Contact,
  ContactSaisi,
  ErreurApi,
  Structure,
  StructureSaisie,
} from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { LogoStructure } from '../../../shared/logo-structure/logo-structure';
import { StructureService } from '../structure.service';

/** Champ texte facultatif : chaîne vide envoyée comme null. */
function ouNull(texte: string): string | null {
  const t = texte.trim();
  return t === '' ? null : t;
}

/**
 * Fiche d'une structure (BF4, BF5, UC3, UC4) : création (/structures/nouvelle) ou modification
 * (/structures/:id), puis ses contacts. Droits (annexe C) :
 * - structure : lecture pour tout compte, modification par le commercial ;
 * - contacts : lecture par le commercial et le trésorier, modification par le commercial.
 * Les contacts n'apparaissent qu'une fois la structure créée : la fiche s'ouvre alors avec un message
 * qui confirme l'enregistrement et propose d'en ajouter. La sécurité est vérifiée par l'API.
 */
@Component({
  imports: [LogoStructure, ReactiveFormsModule, RouterLink],
  templateUrl: './fiche-structure.html',
})
export class FicheStructure {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly routeur = inject(Router);
  private readonly service = inject(StructureService);
  private readonly session = inject(SessionService);

  /** :id de l'URL (withComponentInputBinding) ; absent sur /structures/nouvelle. */
  readonly id = input<string>();

  protected readonly estCreation = computed(() => this.id() === undefined);
  protected readonly peutModifier = computed(() => this.session.niveau() >= 4);
  protected readonly voitContacts = computed(
    () => this.peutModifier() || (this.session.profil()?.tresorier ?? false),
  );

  protected readonly structure = signal<Structure | null>(null);
  protected readonly chargement = signal(false);
  protected readonly erreurChargement = signal<string | null>(null);
  protected readonly envoi = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly succes = signal<string | null>(null);
  /** Vrai quand on arrive juste après la création (état de navigation, perdu si on recharge la page). */
  protected readonly vientDEtreCreee = signal(
    this.routeur.currentNavigation()?.extras.state?.['structureCreee'] === true,
  );

  protected readonly formulaire = this.fb.group({
    nom: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.email, Validators.maxLength(160)]],
    telephone: ['', Validators.maxLength(30)],
    adresse: ['', Validators.maxLength(255)],
    ville: ['', Validators.maxLength(80)],
    pays: ['', Validators.maxLength(60)],
    // https : une image http serait bloquée par le navigateur sur le site en HTTPS.
    logoUrl: ['', [Validators.pattern(/^\s*https:\/\/\S+\s*$/i), Validators.maxLength(255)]],
    estEditeur: [false],
    estDistributeur: [false],
    estExposant: [false],
  });

  // Contacts de la structure
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly chargementContacts = signal(false);
  protected readonly erreurContacts = signal<string | null>(null);
  /** Contact en cours de modification ; null : le formulaire du bas ajoute un contact. */
  protected readonly contactModifie = signal<Contact | null>(null);
  protected readonly envoiContact = signal(false);
  protected readonly erreurContact = signal<string | null>(null);
  protected readonly succesContact = signal<string | null>(null);

  protected readonly formulaireContact = this.fb.group({
    prenom: ['', Validators.maxLength(80)],
    nom: ['', [Validators.required, Validators.maxLength(80)]],
    fonction: ['', Validators.maxLength(80)],
    email: ['', [Validators.email, Validators.maxLength(160)]],
    telMobile: ['', Validators.maxLength(30)],
    telFixe: ['', Validators.maxLength(30)],
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (id !== undefined) this.charger(Number(id));
    });
    // Lecture seule pour les comptes qui ne peuvent pas modifier : champs grisés, pas de boutons.
    effect(() => {
      if (this.peutModifier()) this.formulaire.enable();
      else this.formulaire.disable();
    });
  }

  private charger(id: number): void {
    this.chargement.set(true);
    this.erreurChargement.set(null);
    this.service.detail(id).subscribe({
      next: (s) => {
        this.afficher(s);
        this.chargement.set(false);
        if (this.voitContacts()) this.chargerContacts(s.id);
      },
      error: (reponse: HttpErrorResponse) => {
        this.chargement.set(false);
        this.erreurChargement.set(
          reponse.status === 404
            ? 'Cette structure n’existe pas.'
            : 'La structure n’a pas pu être chargée. Réessayez dans quelques instants.',
        );
      },
    });
  }

  private afficher(s: Structure): void {
    this.structure.set(s);
    this.formulaire.reset({
      nom: s.nom,
      email: s.email ?? '',
      telephone: s.telephone ?? '',
      adresse: s.adresse ?? '',
      ville: s.ville ?? '',
      pays: s.pays ?? '',
      logoUrl: s.logoUrl ?? '',
      estEditeur: s.estEditeur,
      estDistributeur: s.estDistributeur,
      estExposant: s.estExposant,
    });
  }

  /** Un champ touché et invalide : affiche son message. */
  protected invalide(chemin: string): boolean {
    const ctrl = this.formulaire.get(chemin);
    return !!ctrl && ctrl.enabled && ctrl.invalid && ctrl.touched;
  }

  protected contactInvalide(chemin: string): boolean {
    const ctrl = this.formulaireContact.get(chemin);
    return !!ctrl && ctrl.invalid && ctrl.touched;
  }

  enregistrer(): void {
    this.succes.set(null);
    this.vientDEtreCreee.set(false);
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      this.erreur.set('Certains champs sont à corriger.');
      return;
    }
    this.envoi.set(true);
    this.erreur.set(null);

    const existante = this.structure();
    const requete = existante
      ? this.service.modifier(existante.id, this.versRequete())
      : this.service.creer(this.versRequete());
    requete.subscribe({
      next: (s) => {
        this.envoi.set(false);
        if (existante) {
          this.afficher(s);
          this.succes.set('Les modifications sont enregistrées.');
        } else {
          // La structure existe : sa fiche permet maintenant d'ajouter des contacts.
          void this.routeur.navigate(['/structures', s.id], { state: { structureCreee: true } });
        }
      },
      error: (reponse: HttpErrorResponse) => {
        this.envoi.set(false);
        this.erreur.set(this.messagePour(reponse));
      },
    });
  }

  /** Corps de POST /structures ou PUT /structures/:id. */
  private versRequete(): StructureSaisie {
    const v = this.formulaire.getRawValue();
    return {
      nom: v.nom.trim(),
      email: ouNull(v.email),
      telephone: ouNull(v.telephone),
      adresse: ouNull(v.adresse),
      ville: ouNull(v.ville),
      pays: ouNull(v.pays),
      logoUrl: ouNull(v.logoUrl),
      estEditeur: v.estEditeur,
      estDistributeur: v.estDistributeur,
      estExposant: v.estExposant,
    };
  }

  // ---------- Contacts ----------

  private chargerContacts(structureId: number): void {
    this.chargementContacts.set(true);
    this.erreurContacts.set(null);
    this.service.contacts(structureId).subscribe({
      next: (contacts) => {
        this.contacts.set(contacts);
        this.chargementContacts.set(false);
      },
      error: () => {
        this.chargementContacts.set(false);
        this.erreurContacts.set('Les contacts n’ont pas pu être chargés.');
      },
    });
  }

  protected nomComplet(c: Contact): string {
    return [c.prenom, c.nom].filter(Boolean).join(' ');
  }

  /** Ouvre le contact dans le formulaire du bas. */
  protected modifierContact(c: Contact): void {
    this.contactModifie.set(c);
    this.erreurContact.set(null);
    this.succesContact.set(null);
    this.formulaireContact.reset({
      prenom: c.prenom ?? '',
      nom: c.nom,
      fonction: c.fonction ?? '',
      email: c.email ?? '',
      telMobile: c.telMobile ?? '',
      telFixe: c.telFixe ?? '',
    });
    this.allerAuFormulaireContact();
  }

  protected allerAuFormulaireContact(): void {
    // scrollIntoView est absent de certains environnements (jsdom des tests).
    document.getElementById('formulaire-contact')?.scrollIntoView?.({ behavior: 'smooth' });
    document.getElementById('contact-prenom')?.focus({ preventScroll: true });
  }

  protected annulerContact(): void {
    this.contactModifie.set(null);
    this.erreurContact.set(null);
    this.formulaireContact.reset();
  }

  enregistrerContact(): void {
    const s = this.structure();
    if (!s) return;
    if (this.formulaireContact.invalid) {
      this.formulaireContact.markAllAsTouched();
      this.erreurContact.set('Certains champs sont à corriger.');
      return;
    }
    this.envoiContact.set(true);
    this.erreurContact.set(null);
    this.succesContact.set(null);

    const v = this.formulaireContact.getRawValue();
    const saisi: ContactSaisi = {
      nom: v.nom.trim(),
      prenom: ouNull(v.prenom),
      fonction: ouNull(v.fonction),
      email: ouNull(v.email),
      telMobile: ouNull(v.telMobile),
      telFixe: ouNull(v.telFixe),
    };
    const modifie = this.contactModifie();
    const requete = modifie
      ? this.service.modifierContact(s.id, modifie.id, saisi)
      : this.service.ajouterContact(s.id, saisi);
    requete.subscribe({
      next: (c) => {
        this.envoiContact.set(false);
        this.contacts.update((liste) =>
          modifie ? liste.map((x) => (x.id === c.id ? c : x)) : [...liste, c],
        );
        this.annulerContact();
        this.vientDEtreCreee.set(false);
        this.succesContact.set(`Le contact ${this.nomComplet(c)} est enregistré.`);
      },
      error: (reponse: HttpErrorResponse) => {
        this.envoiContact.set(false);
        this.erreurContact.set(this.messagePour(reponse));
      },
    });
  }

  supprimerContact(c: Contact): void {
    const s = this.structure();
    if (!s || !confirm(`Supprimer le contact ${this.nomComplet(c)} ?`)) return;
    this.erreurContacts.set(null);
    this.succesContact.set(null);
    this.service.supprimerContact(s.id, c.id).subscribe({
      next: () => {
        this.contacts.update((liste) => liste.filter((x) => x.id !== c.id));
        if (this.contactModifie()?.id === c.id) this.annulerContact();
      },
      error: (reponse: HttpErrorResponse) => this.erreurContacts.set(this.messagePour(reponse)),
    });
  }

  private messagePour(reponse: HttpErrorResponse): string {
    if (reponse.status === 0)
      return 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';
    const corps = reponse.error as ErreurApi | null;
    if (reponse.status === 403) return 'Seul un commercial peut modifier les structures.';
    if (reponse.status === 404) return 'Cette structure ou ce contact n’existe plus.';
    if ((reponse.status === 400 || reponse.status === 409) && corps?.message) return corps.message;
    return 'L’enregistrement a échoué. Réessayez dans quelques instants.';
  }
}
