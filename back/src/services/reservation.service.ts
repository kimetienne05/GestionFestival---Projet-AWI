import type { Executeur } from '../db/pool.js';
import type { Transactionneur } from '../db/transaction.js';
import { verifierJeuxPlaces } from './reservation-jeu.service.js';
import { creerFestivalDepot, STATUTS_SANS_TABLES } from '../depots/festival.depot.js';
import {
  creerReservationDepot,
  type LigneOccupation,
  type LigneReservation,
  type LigneZoneReservee,
  type ReservationDepot,
} from '../depots/reservation.depot.js';
import { ErreurConflit, ErreurIntrouvable, ErreurMetier } from '../erreurs.js';
import type { UtilisateurConnecte } from '../types/auth.types.js';
import type { Liste } from '../types/festival.types.js';
import type {
  DemandeZone,
  DetailsCapacite,
  FiltreReservations,
  NouvelleReservation,
  ReservationComplete,
  ReservationPublique,
  ReservationSaisie,
  StatutSaisi,
  ZoneSaisie,
} from '../types/reservation.types.js';
import { tablesPourSurface } from './festival.service.js';
import { calculerPrix, enCentimes, enMontant } from './prix-reservation.service.js';

const SANS_TABLES: readonly string[] = STATUTS_SANS_TABLES;

function invalide(message: string): ErreurMetier {
  return new ErreurMetier(400, 'DONNEES_INVALIDES', message);
}

/** Additionne une valeur sur toutes les lignes. */
function somme<T>(lignes: T[], valeur: (ligne: T) => number): number {
  return lignes.reduce((total, ligne) => total + valeur(ligne), 0);
}

/**
 * Compare la demande à la place disponible ; null si tout tient.
 * Une demande qui ne prend pas plus de tables qu'avant est toujours acceptée : si le festival
 * est déjà trop plein (surface réduite après coup), un exposant peut quand même rendre des tables.
 *
 * Deux limites : la capacité de chaque zone, et l'espace total du festival.
 */
export function chercherDepassement(
  demandes: DemandeZone[],
  occupation: LigneOccupation[],
  tablesMaximum: number,
): DetailsCapacite | null {
  const demandeParZone = new Map(demandes.map((d) => [d.zoneId, d.nbTables]));

  const zones = occupation.flatMap((z) => {
    const demandees = demandeParZone.get(z.zone_id) ?? 0;
    const restantes = Math.max(0, z.capacite - z.tables_autres);
    if (demandees <= restantes || demandees <= z.tables_actuelles) return [];
    return [{ id: z.zone_id, nom: z.nom, tablesDemandees: demandees, tablesRestantes: restantes }];
  });

  const demandees = somme(demandes, (d) => d.nbTables);
  const actuelles = somme(occupation, (z) => z.tables_actuelles);
  const restantes = Math.max(0, tablesMaximum - somme(occupation, (z) => z.tables_autres));
  const festival =
    demandees > restantes && demandees > actuelles
      ? { tablesDemandees: demandees, tablesRestantes: restantes }
      : null;

  return zones.length > 0 || festival ? { zones, festival } : null;
}

/** Phrase affichée à l'utilisateur, par exemple « Plus assez de tables : Grand hall (reste 2) ». */
function messageDepassement({ zones, festival }: DetailsCapacite): string {
  const manques = zones.map((z) => `${z.nom} (reste ${z.tablesRestantes})`);
  if (festival) manques.push(`ensemble du festival (reste ${festival.tablesRestantes})`);
  return `Plus assez de tables : ${manques.join(', ')}`;
}

/** Verrouille le festival puis les zones demandées (ADR-008) ; 400 si une zone n'est pas du festival. */
async function verrouillerZonesDemandees(
  client: Executeur,
  festivalId: number,
  demandes: DemandeZone[],
): Promise<void> {
  if (!(await creerFestivalDepot(client).verrouillerFestival(festivalId))) {
    throw new ErreurIntrouvable('Festival introuvable');
  }
  const trouvees = await creerReservationDepot(client).verrouillerZones(
    festivalId,
    demandes.map((d) => d.zoneId),
  );
  const inconnue = demandes.find((d) => !trouvees.includes(d.zoneId));
  if (inconnue) {
    throw invalide(`La zone tarifaire ${inconnue.zoneId} n'existe pas dans ce festival`);
  }
}

/**
 * Verrouille le festival puis les zones demandées, recompte les tables libres et refuse (409)
 * un dépassement (ADR-008). À appeler dans une transaction, AVANT toute écriture : les verrous
 * tiennent jusqu'à la fin de la transaction, donc personne ne prend ces tables entre-temps.
 * `reservationId` vaut null à la création ; sinon ses tables actuelles ne sont pas comptées deux fois.
 */
export async function verifierCapacite(
  client: Executeur,
  festivalId: number,
  reservationId: number | null,
  demandes: DemandeZone[],
): Promise<void> {
  await verrouillerZonesDemandees(client, festivalId, demandes);

  const depot = creerReservationDepot(client);
  const depassement = chercherDepassement(
    demandes,
    await depot.listerOccupation(festivalId, reservationId),
    await depot.trouverTablesMaximum(festivalId),
  );
  if (depassement) {
    throw new ErreurConflit('CAPACITE_DEPASSEE', messageDepassement(depassement), depassement);
  }
}

/** Convertit les surfaces en tables, arrondies au-dessus (Q23) ; la surface demandée est conservée. */
function enTables(zones: ZoneSaisie[], tailleTableM2: number): DemandeZone[] {
  return zones.map((z) =>
    'nbTables' in z
      ? { ...z, surfaceM2: null }
      : { ...z, nbTables: tablesPourSurface(Number(z.surfaceM2), tailleTableM2) },
  );
}

function versComplete(r: LigneReservation, zones: LigneZoneReservee[]): ReservationComplete {
  return {
    id: r.id,
    festivalId: r.festival_id,
    exposant: { id: r.exposant_id, nom: r.exposant_nom },
    statut: r.statut_effectif,
    statutModifieLe: r.statut_modifie_le,
    aRembourser: r.a_rembourser,
    facturable: r.facturable,
    zones: zones.map((z) => ({
      zoneId: z.zone_id,
      nom: z.nom,
      nbTables: z.nb_tables,
      surfaceM2: z.surface_m2,
    })),
    reserveeLe: r.reservee_le,
    exposantSeDeplace: r.exposant_se_deplace,
    animationParAssociation: r.animation_par_association,
    notes: r.notes,
    listeJeuxDemandeeLe: r.liste_jeux_demandee_le,
    listeJeuxObtenueLe: r.liste_jeux_obtenue_le,
    jeuxRecusLe: r.jeux_recus_le,
    tablesOffertes: r.tables_offertes,
    remiseMontant: r.remise_montant,
    valideeLe: r.validee_le,
    creeLe: r.cree_le,
    modifieeLe: r.modifiee_le,
    prix: calculerPrix(
      zones.map((z) => ({
        zoneId: z.zone_id,
        nom: z.nom,
        nbTables: z.nb_tables,
        prixTable: z.prix_table,
        remisePrecommandePct: z.remise_precommande_pct,
        dateLimiteRemise: z.date_limite_remise,
      })),
      r.reservee_le,
      r.facturable,
      { tablesOffertes: r.tables_offertes, remiseMontant: r.remise_montant },
    ),
  };
}

/** Informations commerciales : commercial, administrateur et trésorier seulement (ADR-002, annexe C). */
export function voitFormeComplete(
  u: Pick<UtilisateurConnecte, 'niveau' | 'estTresorier'>,
): boolean {
  return u.niveau >= 4 || u.estTresorier;
}

/** Construit la forme publique en recopiant seulement les champs autorisés (liste blanche, ADR-002). */
function versPublique(r: LigneReservation, zones: LigneZoneReservee[]): ReservationPublique {
  return {
    id: r.id,
    festivalId: r.festival_id,
    exposant: { id: r.exposant_id, nom: r.exposant_nom },
    zones: zones.map((z) => ({ zoneId: z.zone_id, nom: z.nom, nbTables: z.nb_tables })),
  };
}

/** Refuse (400) une remise plus grande que ce qui est réservé : sans doute une faute de frappe. */
function verifierRemises(r: ReservationComplete): ReservationComplete {
  const nbTables = somme(r.zones, (z) => z.nbTables);
  if (r.tablesOffertes > nbTables) {
    throw invalide(`Tables offertes : ${r.tablesOffertes}, mais ${nbTables} réservée(s)`);
  }
  const prix = enCentimes(r.prix.tables) + enCentimes(r.prix.repas);
  if (enCentimes(r.remiseMontant) > prix) {
    throw invalide(`La remise (${r.remiseMontant} €) dépasse le prix (${enMontant(prix)} €)`);
  }
  return r;
}

/** Vrai si ni la remise ni les tables n'ont changé. */
function memeRemise(avant: ReservationComplete, apres: ReservationComplete): boolean {
  const cle = (r: ReservationComplete) =>
    JSON.stringify([r.tablesOffertes, r.remiseMontant, r.zones.map((z) => [z.zoneId, z.nbTables])]);
  return cle(avant) === cle(apres);
}

/** Règles métier des réservations ; ne connaît rien de HTTP (ADR-005). */
export function creerReservationService(depot: ReservationDepot, transaction: Transactionneur) {
  async function trouver(id: number, source = depot): Promise<ReservationComplete> {
    const ligne = await source.trouverParId(id);
    if (!ligne) throw new ErreurIntrouvable('Réservation introuvable');
    return versComplete(ligne, await source.listerZonesReservees([id]));
  }

  /**
   * Convertit, vérifie la place, puis enregistre les tables. Le festival est verrouillé avant de
   * lire sa taille de table : elle ne peut pas changer entre la conversion et l'enregistrement.
   *
   * Une réservation annulée ou absente n'occupe aucune table : sa place n'est pas vérifiée ici.
   * Elle doit l'être quand la réservation redevient active (`verifierCapacite`, avant le changement).
   */
  async function enregistrerZones(
    client: Executeur,
    festivalId: number,
    reservationId: number,
    zones: ZoneSaisie[],
  ): Promise<void> {
    const festival = creerFestivalDepot(client);
    await festival.verrouillerFestival(festivalId);
    const parametres = await festival.trouverParametres(festivalId);
    if (!parametres) throw new ErreurIntrouvable('Festival introuvable');

    const demandes = enTables(zones, Number(parametres.taille_table_m2));
    const ecriture = creerReservationDepot(client);
    const reservation = await ecriture.trouverParId(reservationId);
    if (!reservation) throw new ErreurIntrouvable('Réservation introuvable');

    const active = !SANS_TABLES.includes(reservation.statut_effectif);
    if (active) {
      await verifierCapacite(client, festivalId, reservationId, demandes);
    } else {
      await verrouillerZonesDemandees(client, festivalId, demandes);
    }
    await ecriture.remplacerZones(reservationId, demandes);
    if (active) await verifierJeuxPlaces(client, festivalId, reservationId);

    if (SANS_TABLES.includes(reservation.statut_effectif)) {
      await verrouillerZonesDemandees(client, festivalId, demandes);
    } else {
      await verifierCapacite(client, festivalId, reservationId, demandes);
    }
    await ecriture.remplacerZones(reservationId, demandes);
  }

  return {
    trouver: (id: number) => trouver(id),

    /**
     * Détail, sous la forme que le compte a le droit de voir. Une réservation pas encore validée,
     * annulée ou absente répond 404 aux autres rôles : son existence n'est pas révélée (ADR-002).
     */
    async consulter(
      id: number,
      utilisateur: UtilisateurConnecte,
    ): Promise<ReservationComplete | ReservationPublique> {
      if (voitFormeComplete(utilisateur)) return trouver(id);
      const ligne = await depot.trouverParId(id);
      if (!ligne || ligne.validee_le === null || SANS_TABLES.includes(ligne.statut_effectif)) {
        throw new ErreurIntrouvable('Réservation introuvable');
      }
      return versPublique(ligne, await depot.listerZonesReservees([id]));
    },

    /** Réservations d'un festival, avec les mêmes formes et la même visibilité que le détail. */
    async lister(
      filtre: FiltreReservations,
      utilisateur: UtilisateurConnecte,
    ): Promise<Liste<ReservationComplete | ReservationPublique>> {
      const complete = voitFormeComplete(utilisateur);
      // Trier par statut ou par date d'ouverture révélerait ces informations par l'ordre.
      if (!complete && filtre.tri !== 'exposant') throw invalide('« tri » doit valoir exposant');

      const [lignes, total] = await Promise.all([
        depot.lister(filtre, !complete),
        depot.compter(filtre.festivalId, !complete),
      ]);
      const versForme = complete ? versComplete : versPublique;
      const zones = await depot.listerZonesReservees(lignes.map((r) => r.id));
      return {
        elements: lignes.map((r) =>
          versForme(
            r,
            zones.filter((z) => z.reservation_id === r.id),
          ),
        ),
        total,
      };
    },

    /** Ouvre le dossier d'un exposant pour un festival : un seul par couple (festival, exposant). */
    async creer(r: NouvelleReservation, createurId: number): Promise<ReservationComplete> {
      return transaction(async (client) => {
        const ecriture = creerReservationDepot(client);

        // Festival verrouillé en premier (ADR-008) : deux créations simultanées passent l'une après l'autre.
        if (!(await creerFestivalDepot(client).verrouillerFestival(r.festivalId))) {
          throw invalide('« festivalId » doit désigner un festival existant');
        }
        const exposant = await ecriture.trouverRolesExposant(r.exposantId);
        if (!exposant?.est_exposant) {
          throw invalide('« exposantId » doit désigner un exposant existant');
        }
        const reservationId = await ecriture.trouverIdParExposant(r.festivalId, r.exposantId);
        if (reservationId !== null) {
          throw new ErreurConflit(
            'RESERVATION_EXISTANTE',
            'Cet exposant a déjà un dossier pour ce festival : modifiez-le',
            { reservationId },
          );
        }

        // L'association se réserve des espaces sans les payer (BF7).
        const id = await ecriture.inserer(r, createurId, !exposant.est_association);
        await enregistrerZones(client, r.festivalId, id, r.zones);
        return verifierRemises(await trouver(id, ecriture));
      });
    },

    /** Remplace le contenu d'un dossier ; une réservation déjà validée le reste. */
    async modifier(id: number, r: ReservationSaisie): Promise<ReservationComplete> {
      return transaction(async (client) => {
        const ecriture = creerReservationDepot(client);
        const festivalId = await ecriture.trouverFestivalId(id);
        if (festivalId === null) throw new ErreurIntrouvable('Réservation introuvable');

        const avant = await trouver(id, ecriture);
        await enregistrerZones(client, festivalId, id, r.zones);
        await ecriture.modifier(id, r);
        const apres = await trouver(id, ecriture);
        // Remise et tables inchangées : on ne bloque pas une note si le prix d'une zone a baissé.
        return memeRemise(avant, apres) ? apres : verifierRemises(apres);
      });
    },

    /**
     * Change l'étape du workflow (BF9). Un dossier absent ou annulé n'occupe plus ses tables : s'il
     * redevient actif, il faut qu'elles soient encore libres, sinon 409 (ADR-008).
     */
    async changerStatut(id: number, statut: StatutSaisi): Promise<ReservationComplete> {
      return transaction(async (client) => {
        const ecriture = creerReservationDepot(client);
        const festivalId = await ecriture.trouverFestivalId(id);
        if (festivalId === null) throw new ErreurIntrouvable('Réservation introuvable');

        // Festival verrouillé avant de lire le dossier : ni son statut ni ses tables ne changent ensuite.
        await creerFestivalDepot(client).verrouillerFestival(festivalId);
        const actuelle = await trouver(id, ecriture);
        if (SANS_TABLES.includes(actuelle.statut) && !SANS_TABLES.includes(statut)) {
          await verifierCapacite(client, festivalId, id, actuelle.zones);
          await verifierJeuxPlaces(client, festivalId, id);
        }
        await ecriture.changerStatut(id, statut);
        return trouver(id, ecriture);
      });
    },

    /**
     * Valide la réservation : les autres rôles la voient, sous sa forme publique (BF16, ADR-002).
     * La valider de nouveau ne change rien.
     */
    async valider(id: number): Promise<ReservationComplete> {
      return transaction(async (client) => {
        const ecriture = creerReservationDepot(client);
        const festivalId = await ecriture.trouverFestivalId(id);
        if (festivalId === null) throw new ErreurIntrouvable('Réservation introuvable');

        // Même verrou que pour modifier les tables ou le statut : ils ne changent pas entre-temps.
        await creerFestivalDepot(client).verrouillerFestival(festivalId);
        const actuelle = await trouver(id, ecriture);
        if (SANS_TABLES.includes(actuelle.statut)) {
          throw new ErreurConflit(
            'RESERVATION_INACTIVE',
            "Cette réservation est annulée ou l'exposant est absent : elle ne se valide pas",
          );
        }
        if (actuelle.zones.length === 0) {
          throw new ErreurConflit(
            'RESERVATION_SANS_TABLE',
            'Cette réservation ne contient aucune table : ajoutez-en avant de la valider',
          );
        }
        await ecriture.valider(id);
        return trouver(id, ecriture);
      });
    },
  };
}

export type ReservationService = ReturnType<typeof creerReservationService>;
