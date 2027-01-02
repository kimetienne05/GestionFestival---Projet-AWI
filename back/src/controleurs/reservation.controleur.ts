import type { Request, Response } from 'express';
import { ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { AnnulationReservationService } from '../services/annulation-reservation.service.js';
import type { ReservationService } from '../services/reservation.service.js';
import type {
  FiltreReservations,
  NouvelleReservation,
  Remises,
  ReservationSaisie,
  StatutSaisi,
  TriReservation,
  ZoneSaisie,
} from '../types/reservation.types.js';
import { lireDate, lirePagination } from './festival.controleur.js';

const TRIS: readonly TriReservation[] = ['exposant', 'statut', 'creeLe'];
const STATUTS: readonly StatutSaisi[] = [
  'pas_contacte',
  'contacte',
  'discussion',
  'sera_absent',
  'considere_absent',
  'present',
];
const ENTIER_MAX = 2_147_483_647; // type INT de PostgreSQL
const TABLES_MAX = 10_000; // comme la capacité d'une zone
const NOTES_MAX = 5_000;

function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/** Identifiant de l'URL : entier positif, sinon 404. */
function lireId(valeur: unknown): number {
  const n = typeof valeur === 'string' && /^\d{1,9}$/.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isInteger(n) || n < 1) throw new ErreurIntrouvable('Réservation introuvable');
  return n;
}

function lireEntier(valeur: unknown, nom: string, max: number): number {
  if (typeof valeur !== 'number' || !Number.isInteger(valeur) || valeur < 1 || valeur > max) {
    throw invalide(`« ${nom} » doit être un entier entre 1 et ${max}`);
  }
  return valeur;
}

function lireBooleen(valeur: unknown, nom: string): boolean {
  if (typeof valeur !== 'boolean') throw invalide(`« ${nom} » doit valoir true ou false`);
  return valeur;
}

function lireDateOuNull(valeur: unknown, nom: string): string | null {
  return valeur === null ? null : lireDate(valeur, nom);
}

/** Remises : « tablesOffertes » ou « remiseMontant », l'autre vaut 0 (pas de cumul, Q19). */
function lireRemises(c: Record<string, unknown>): Remises {
  const tablesOffertes = c['tablesOffertes'];
  if (
    typeof tablesOffertes !== 'number' ||
    !Number.isInteger(tablesOffertes) ||
    tablesOffertes < 0 ||
    tablesOffertes > TABLES_MAX
  ) {
    throw invalide(`« tablesOffertes » doit être un entier entre 0 et ${TABLES_MAX}`);
  }
  const remiseMontant = c['remiseMontant'];
  if (typeof remiseMontant !== 'string' || !/^\d{1,8}(\.\d{1,2})?$/.test(remiseMontant)) {
    throw invalide('« remiseMontant » doit être un montant comme "50.00" ("0" : pas de remise)');
  }
  if (tablesOffertes > 0 && Number(remiseMontant) > 0) {
    throw invalide(
      'Les remises ne se cumulent pas : des tables offertes ou un montant, pas les deux',
    );
  }
  return { tablesOffertes, remiseMontant };
}

/** Notes : texte ou null ; un texte vide donne null. PostgreSQL refuse le caractère nul. */
function lireNotes(valeur: unknown): string | null {
  if (valeur === null) return null;
  if (typeof valeur !== 'string' || valeur.trim().length > NOTES_MAX || valeur.includes('\u0000')) {
    throw invalide(`« notes » doit être un texte de ${NOTES_MAX} caractères au plus, ou null`);
  }
  return valeur.trim() || null;
}

/** Une zone se demande en tables OU en m², jamais les deux : { zoneId, nbTables } ou { zoneId, surfaceM2 }. */
function lireZoneSaisie(valeur: unknown, libelle: string): ZoneSaisie {
  const z = (valeur ?? {}) as Record<string, unknown>;
  const zoneId = lireEntier(z['zoneId'], `${libelle}.zoneId`, ENTIER_MAX);
  if ((z['nbTables'] === undefined) === (z['surfaceM2'] === undefined)) {
    throw invalide(`« ${libelle} » doit contenir soit « nbTables », soit « surfaceM2 »`);
  }
  if (z['nbTables'] !== undefined) {
    return { zoneId, nbTables: lireEntier(z['nbTables'], `${libelle}.nbTables`, TABLES_MAX) };
  }
  const surface = z['surfaceM2'];
  if (
    typeof surface !== 'string' ||
    !/^\d{1,5}(\.\d{1,2})?$/.test(surface) ||
    Number(surface) <= 0
  ) {
    throw invalide(`« ${libelle}.surfaceM2 » doit être une surface comme "10.50"`);
  }
  return { zoneId, surfaceM2: surface };
}

function lireZones(valeur: unknown): ZoneSaisie[] {
  if (!Array.isArray(valeur) || valeur.length > 50) {
    throw invalide('« zones » doit être une liste de 50 zones au plus (vide : aucune table)');
  }
  const zones = valeur.map((z, rang) => lireZoneSaisie(z, `zones[${rang}]`));
  if (new Set(zones.map((z) => z.zoneId)).size !== zones.length) {
    throw invalide('« zones » ne doit pas citer deux fois la même zone');
  }
  return zones;
}

/**
 * Vérifie le corps de PUT /reservations/:id : remplacement complet, tous les champs sont
 * obligatoires. Un champ oublié est refusé, pour ne pas effacer des tables ou des notes sans le dire.
 */
export function lireReservation(corps: unknown): ReservationSaisie {
  const c = (corps ?? {}) as Record<string, unknown>;
  return {
    zones: lireZones(c['zones']),
    reserveeLe: lireDateOuNull(c['reserveeLe'], 'reserveeLe'),
    exposantSeDeplace: lireBooleen(c['exposantSeDeplace'], 'exposantSeDeplace'),
    animationParAssociation: lireBooleen(c['animationParAssociation'], 'animationParAssociation'),
    notes: lireNotes(c['notes']),
    listeJeuxDemandeeLe: lireDateOuNull(c['listeJeuxDemandeeLe'], 'listeJeuxDemandeeLe'),
    listeJeuxObtenueLe: lireDateOuNull(c['listeJeuxObtenueLe'], 'listeJeuxObtenueLe'),
    jeuxRecusLe: lireDateOuNull(c['jeuxRecusLe'], 'jeuxRecusLe'),
    ...lireRemises(c),
  };
}

/** Vérifie le corps de POST /reservations : le festival et l'exposant suffisent (premier contact). */
export function lireNouvelleReservation(corps: unknown): NouvelleReservation {
  const c = (corps ?? {}) as Record<string, unknown>;
  return {
    festivalId: lireEntier(c['festivalId'], 'festivalId', ENTIER_MAX),
    exposantId: lireEntier(c['exposantId'], 'exposantId', ENTIER_MAX),
    ...lireReservation({
      zones: [],
      reserveeLe: null,
      exposantSeDeplace: false,
      animationParAssociation: false,
      notes: null,
      listeJeuxDemandeeLe: null,
      listeJeuxObtenueLe: null,
      jeuxRecusLe: null,
      tablesOffertes: 0,
      remiseMontant: '0',
      ...c,
    }),
  };
}

/** Vérifie le corps de PATCH /reservations/:id/statut : { statut }. */
export function lireStatut(corps: unknown): StatutSaisi {
  const statut = ((corps ?? {}) as Record<string, unknown>)['statut'];
  if (statut === 'annulee') {
    throw invalide("Une réservation s'annule avec l'action d'annulation, pas par son statut");
  }
  if (!STATUTS.includes(statut as StatutSaisi)) {
    throw invalide(`« statut » doit valoir ${STATUTS.join(', ')}`);
  }
  return statut as StatutSaisi;
}

/** Valide ?festival (obligatoire), ?page, ?taille, ?tri et ?ordre. */
export function lireFiltreReservations(query: Request['query']): FiltreReservations {
  const festival = query['festival'];
  if (typeof festival !== 'string' || !/^\d{1,9}$/.test(festival)) {
    throw invalide('« festival » est obligatoire : identifiant du festival');
  }
  const tri = query['tri'] ?? 'exposant';
  if (!TRIS.includes(tri as TriReservation)) {
    throw invalide('« tri » doit valoir exposant, statut ou creeLe');
  }
  const ordre = query['ordre'] ?? 'asc';
  if (ordre !== 'asc' && ordre !== 'desc') throw invalide('« ordre » doit valoir asc ou desc');
  return {
    ...lirePagination(query),
    festivalId: Number(festival),
    tri: tri as TriReservation,
    ordre,
  };
}

/** Lit la requête, appelle le service, choisit le code HTTP (ADR-005). */
export function creerReservationControleur(
  service: ReservationService,
  annulation: AnnulationReservationService,
) {
  return {
    async lister(req: Request, res: Response): Promise<void> {
      res
        .status(200)
        .json(await service.lister(lireFiltreReservations(req.query), req.utilisateur!));
    },

    async trouver(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.consulter(lireId(req.params['id']), req.utilisateur!));
    },

    async creer(req: Request, res: Response): Promise<void> {
      const reservation = await service.creer(
        lireNouvelleReservation(req.body),
        req.utilisateur!.id, // toujours présent : la route passe par authentifier
      );
      res.status(201).location(`/api/v1/reservations/${reservation.id}`).json(reservation);
    },

    async modifier(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      res.status(200).json(await service.modifier(id, lireReservation(req.body)));
    },

    async changerStatut(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      res.status(200).json(await service.changerStatut(id, lireStatut(req.body)));
    },

    async valider(req: Request, res: Response): Promise<void> {
      res.status(200).json(await service.valider(lireId(req.params['id'])));
    },

    async annuler(req: Request, res: Response): Promise<void> {
      const id = lireId(req.params['id']);
      res.status(200).json(await annulation.annuler(id, req.utilisateur!.id));
    },
  };
}
