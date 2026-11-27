
-- Schema initial de la base (DAT section 5, figure 3).
-- Applique une seule fois par le lanceur de migrations, dans une transaction :
-- pas de BEGIN / COMMIT ici. Ne plus modifier ce fichier une fois fusionne dans main :
-- toute evolution passe par une nouvelle migration (002_..., comme mentionné dans ADR-010).

-- Conventions (CONTRIBUTING.md, .claude/rules/db.md) qu'on a appliqué :

-- - tables et colonnes en snake_case, au singulier ; cle primaire id ; cle etrangere <table>_id ;
-- - montants en NUMERIC(10,2) ; horodatages en TIMESTAMPTZ ; dates calendaires en DATE ;
-- - etats en VARCHAR + CHECK (plus simple a faire evoluer qu'un ENUM) ;
-- - cles etrangeres en RESTRICT par defaut, CASCADE pour les seules donnees dependantes ;
-- - un index sur chaque cle etrangere.


-- Festivals et zones

CREATE TABLE festival (
                          id                SERIAL PRIMARY KEY,
                          nom               VARCHAR(120) NOT NULL UNIQUE,
                          lieu              VARCHAR(120) NOT NULL,
                          date_debut        DATE NOT NULL,
                          date_fin          DATE NOT NULL CHECK (date_fin >= date_debut),
                          surface_totale_m2 INT NOT NULL CHECK (surface_totale_m2 > 0),
                          taille_table_m2   NUMERIC(4,2) NOT NULL DEFAULT 4.0 CHECK (taille_table_m2 > 0),  -- Q23
                          prix_repas        NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (prix_repas >= 0),       -- propre au festival
                          cree_le           TIMESTAMPTZ NOT NULL DEFAULT now()  -- festival courant par defaut : le dernier cree
);

-- Zone tarifaire : prix de la table et capacite (en tables).
-- Supprimee avec son festival ; une zone reservee ne peut pas etre supprimee (FK de reservation_zone).

CREATE TABLE zone_tarifaire (
                                id                     SERIAL PRIMARY KEY,
                                festival_id            INT NOT NULL REFERENCES festival(id) ON DELETE CASCADE,
                                nom                    VARCHAR(40) NOT NULL,
                                capacite               INT NOT NULL CHECK (capacite > 0),
                                prix_table             NUMERIC(10,2) NOT NULL CHECK (prix_table >= 0),
                                remise_precommande_pct NUMERIC(5,2) NOT NULL DEFAULT 0
                                    CHECK (remise_precommande_pct BETWEEN 0 AND 100),
                                date_limite_remise     DATE,
                                UNIQUE (festival_id, nom)            -- sert aussi d'index sur festival_id
);

-- Zone du plan : emplacement physique, rattache a une zone tarifaire.

CREATE TABLE zone_plan (
                           id                SERIAL PRIMARY KEY,
                           festival_id       INT NOT NULL REFERENCES festival(id) ON DELETE CASCADE,
                           zone_tarifaire_id INT NOT NULL REFERENCES zone_tarifaire(id) ON DELETE RESTRICT,
                           nom               VARCHAR(80) NOT NULL,
                           nb_tables         INT NOT NULL CHECK (nb_tables > 0),
                           UNIQUE (festival_id, nom)            -- sert aussi d'index sur festival_id
);
CREATE INDEX zone_plan_zone_tarifaire_idx ON zone_plan (zone_tarifaire_id);


-- Structures et contacts

-- Une seule table pour toutes les structures : une meme entreprise peut etre
-- editeur, distributeur et exposant a la fois (indicateurs cumulables).

CREATE TABLE structure (
                           id               SERIAL PRIMARY KEY,
                           nom              VARCHAR(120) NOT NULL,
                           email            VARCHAR(160),
                           telephone        VARCHAR(30),
                           adresse          VARCHAR(255),          -- utile sur la facture (a confirmer)
                           pays             VARCHAR(60),
                           ville            VARCHAR(80),
                           logo_url         VARCHAR(255),
                           est_editeur      BOOLEAN NOT NULL DEFAULT FALSE,
                           est_distributeur BOOLEAN NOT NULL DEFAULT FALSE,
                           est_exposant     BOOLEAN NOT NULL DEFAULT FALSE,
                           est_association  BOOLEAN NOT NULL DEFAULT FALSE,
                           client_douteux   BOOLEAN NOT NULL DEFAULT FALSE  -- cheque refuse
);

-- Une seule structure peut representer l'association elle-meme.

CREATE UNIQUE INDEX structure_une_seule_association ON structure (est_association) WHERE est_association;
CREATE INDEX structure_nom_idx ON structure (nom);

-- Personne a contacter chez une structure ; supprimee avec sa structure.

CREATE TABLE contact (
                         id           SERIAL PRIMARY KEY,
                         structure_id INT NOT NULL REFERENCES structure(id) ON DELETE CASCADE,
                         nom          VARCHAR(80) NOT NULL,
                         prenom       VARCHAR(80),
                         tel_mobile   VARCHAR(30),
                         tel_fixe     VARCHAR(30),
                         fonction     VARCHAR(80),
                         email        VARCHAR(160)
);
CREATE INDEX contact_structure_idx ON contact (structure_id);


-- Comptes

-- Comptes de l'association (pas les exposants). Le role hierarchique est un
-- niveau entier, le tresorier un indicateur a part. Niveaux : 1 membre_orga,
-- 2 gestionnaire_jeux, 3 gestionnaire_plan, 4 commercial, 5 admin.
-- Un tresorier a au moins le niveau 1 : il voit tout comme un membre (Q21).
-- Le dernier administrateur ne peut etre ni supprime ni retrograde : controle dans le service.

CREATE TABLE utilisateur (
                             id                SERIAL PRIMARY KEY,
                             login             VARCHAR(60) NOT NULL UNIQUE,
                             mot_de_passe_hash VARCHAR(255) NOT NULL,
                             niveau            SMALLINT NOT NULL CHECK (niveau BETWEEN 1 AND 5),
                             est_tresorier     BOOLEAN NOT NULL DEFAULT FALSE,
                             actif             BOOLEAN NOT NULL DEFAULT TRUE,
                             cree_le           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Jeux

CREATE TABLE type_jeu (
                          id      SERIAL PRIMARY KEY,
                          libelle VARCHAR(60) NOT NULL UNIQUE    -- Tout public, Ambiance, Experts...
);

CREATE TABLE jeu (
                     id              SERIAL PRIMARY KEY,
                     nom             VARCHAR(160) NOT NULL,
                     auteurs         VARCHAR(255),          -- descriptif uniquement
                     editeur_id      INT NOT NULL REFERENCES structure(id) ON DELETE RESTRICT,
                     distributeur_id INT REFERENCES structure(id) ON DELETE RESTRICT,
                     type_jeu_id     INT REFERENCES type_jeu(id) ON DELETE RESTRICT,
                     age_min         INT CHECK (age_min >= 0),
                     age_max         INT CHECK (age_max IS NULL OR age_max >= age_min),
                     nb_joueurs_min  INT CHECK (nb_joueurs_min > 0),
                     nb_joueurs_max  INT CHECK (nb_joueurs_max IS NULL OR nb_joueurs_max >= nb_joueurs_min),
                     duree_min       INT CHECK (duree_min > 0),
                     prototype       BOOLEAN NOT NULL DEFAULT FALSE,
                     regles_pdf      VARCHAR(255)           -- nom du fichier dans le volume regles (ADR-012)
);

CREATE INDEX jeu_editeur_idx ON jeu (editeur_id);
CREATE INDEX jeu_distributeur_idx ON jeu (distributeur_id);
CREATE INDEX jeu_type_jeu_idx ON jeu (type_jeu_id);
CREATE INDEX jeu_nom_idx ON jeu (nom);


-- Reservations (dossier d'un exposant pour un festival)
-- Existe des le premier contact et porte le workflow. Une seule par (festival, exposant).

CREATE TABLE reservation (
                             id                        SERIAL PRIMARY KEY,
                             festival_id               INT NOT NULL REFERENCES festival(id) ON DELETE RESTRICT,
                             exposant_id               INT NOT NULL REFERENCES structure(id) ON DELETE RESTRICT,
                             createur_id               INT NOT NULL REFERENCES utilisateur(id) ON DELETE RESTRICT,
                             statut                    VARCHAR(20) NOT NULL DEFAULT 'pas_contacte'
                                 CHECK (statut IN ('pas_contacte','contacte','discussion','sera_absent',
                                                   'considere_absent','present','annulee')),    -- liste a confirmer
                             facturable                BOOLEAN NOT NULL DEFAULT TRUE,         -- FALSE : l'association
                             reservee_le               DATE,                                  -- remise de precommande
                             tables_offertes           INT NOT NULL DEFAULT 0 CHECK (tables_offertes >= 0),
                             remise_montant            NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (remise_montant >= 0),
                             nb_repas                  INT NOT NULL DEFAULT 0 CHECK (nb_repas >= 0),
                             exposant_se_deplace       BOOLEAN NOT NULL DEFAULT FALSE,
                             animation_par_association BOOLEAN NOT NULL DEFAULT FALSE,
                             liste_jeux_demandee_le    DATE,
                             liste_jeux_obtenue_le     DATE,
                             jeux_recus_le             DATE,
                             notes                     TEXT,          -- notes propres au festival (CRM)
                             validee_le                TIMESTAMPTZ,   -- NULL tant que non validee (ADR-002)
                             cree_le                   TIMESTAMPTZ NOT NULL DEFAULT now(),
                             modifiee_le               TIMESTAMPTZ NOT NULL DEFAULT now(),
                             UNIQUE (festival_id, exposant_id),
                                 CHECK (tables_offertes = 0 OR remise_montant = 0)
);

CREATE INDEX reservation_suivi_idx ON reservation (festival_id, statut);
CREATE INDEX reservation_exposant_idx ON reservation (exposant_id);
CREATE INDEX reservation_createur_idx ON reservation (createur_id);

-- Tables reservees par zone tarifaire : une ligne par couple (reservation, zone).
CREATE TABLE reservation_zone (
                                  reservation_id    INT NOT NULL REFERENCES reservation(id) ON DELETE CASCADE,
                                  zone_tarifaire_id INT NOT NULL REFERENCES zone_tarifaire(id) ON DELETE RESTRICT,
                                  nb_tables         INT NOT NULL CHECK (nb_tables > 0),
                                  surface_m2        NUMERIC(8,2) CHECK (surface_m2 > 0),  -- si la demande etait en m2
                                  PRIMARY KEY (reservation_id, zone_tarifaire_id)
);
CREATE INDEX reservation_zone_zone_idx ON reservation_zone (zone_tarifaire_id);

-- Jeux presentes par une reservation, et leur place sur le plan.
-- Coherence zone_plan / zones tarifaires de la reservation : controlee dans le service.

CREATE TABLE reservation_jeu (
                                 id             SERIAL PRIMARY KEY,
                                 reservation_id INT NOT NULL REFERENCES reservation(id) ON DELETE CASCADE,
                                 jeu_id         INT NOT NULL REFERENCES jeu(id) ON DELETE RESTRICT,
                                 zone_plan_id   INT REFERENCES zone_plan(id) ON DELETE RESTRICT,  -- NULL tant que non place
                                 nb_exemplaires INT NOT NULL DEFAULT 1 CHECK (nb_exemplaires > 0),
                                 part_table     NUMERIC(4,2) NOT NULL DEFAULT 1 CHECK (part_table > 0),  -- 0.5 : table partagee
                                 UNIQUE (reservation_id, jeu_id)      -- sert aussi d'index sur reservation_id
);
CREATE INDEX reservation_jeu_jeu_idx ON reservation_jeu (jeu_id);
CREATE INDEX reservation_jeu_zone_plan_idx ON reservation_jeu (zone_plan_id);

-- Prise de contact datee avec un exposant, pour un festival (historique CRM).

CREATE TABLE contact_suivi (
                               id             SERIAL PRIMARY KEY,
                               reservation_id INT NOT NULL REFERENCES reservation(id) ON DELETE CASCADE,
                               contact_id     INT REFERENCES contact(id) ON DELETE SET NULL,
                               auteur_id      INT NOT NULL REFERENCES utilisateur(id) ON DELETE RESTRICT,
                               date_contact   DATE NOT NULL,
                               notes          TEXT
);
CREATE INDEX contact_suivi_reservation_idx ON contact_suivi (reservation_id);
CREATE INDEX contact_suivi_contact_idx ON contact_suivi (contact_id);
CREATE INDEX contact_suivi_auteur_idx ON contact_suivi (auteur_id);


-- Facturation

CREATE TABLE facture (
                         id               SERIAL PRIMARY KEY,
                         type             VARCHAR(7) NOT NULL DEFAULT 'facture' CHECK (type IN ('facture','avoir')),
                         reservation_id   INT NOT NULL REFERENCES reservation(id) ON DELETE RESTRICT,
                         remplace_id      INT REFERENCES facture(id) ON DELETE RESTRICT,  -- facture annulee qu'elle remplace
                         avoir_de_id      INT UNIQUE REFERENCES facture(id) ON DELETE RESTRICT,  -- facture annulee par cet avoir
                         numero           VARCHAR(30) NOT NULL UNIQUE,
                         exposant_nom     VARCHAR(120) NOT NULL,  -- coordonnees figees
                         exposant_adresse VARCHAR(255),
                         montant_total    NUMERIC(10,2) NOT NULL,
                         creee_par        INT NOT NULL REFERENCES utilisateur(id) ON DELETE RESTRICT,
                         emise_le         TIMESTAMPTZ NOT NULL DEFAULT now(),
                         statut           VARCHAR(15) NOT NULL DEFAULT 'emise'
                             CHECK (statut IN ('emise','annulee','a_rembourser','remboursee')),
                         annulee_le       TIMESTAMPTZ,
                         remboursee_le    TIMESTAMPTZ,
                         CHECK ((type = 'avoir') = (avoir_de_id IS NOT NULL)),
                         CHECK ((type = 'facture' AND montant_total >= 0) OR (type = 'avoir' AND montant_total <= 0))
 );

-- Compteur unique des numeros de pieces (factures et avoirs), une seule ligne.

CREATE TABLE compteur_piece (
    id             SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    dernier_numero INT NOT NULL DEFAULT 0 CHECK (dernier_numero >= 0)
);

INSERT INTO compteur_piece DEFAULT VALUES;

CREATE INDEX facture_reservation_idx ON facture (reservation_id);
CREATE INDEX facture_remplace_idx ON facture (remplace_id);
CREATE INDEX facture_creee_par_idx ON facture (creee_par);

-- Lignes figees au moment de l'emission (instantane de la reservation).

CREATE TABLE facture_ligne (
                               id            SERIAL PRIMARY KEY,
                               facture_id    INT NOT NULL REFERENCES facture(id) ON DELETE RESTRICT,
                               libelle       VARCHAR(200) NOT NULL,     -- "Zone premium - 3 tables"
                               quantite      NUMERIC(8,2) NOT NULL CHECK (quantite > 0),
                               prix_unitaire NUMERIC(10,2) NOT NULL,    -- negatif pour une remise ou un avoir
                               montant       NUMERIC(10,2) NOT NULL
);
CREATE INDEX facture_ligne_facture_idx ON facture_ligne (facture_id);

CREATE TABLE paiement (
                          id             SERIAL PRIMARY KEY,
                          facture_id     INT NOT NULL REFERENCES facture(id) ON DELETE RESTRICT,
                          montant        NUMERIC(10,2) NOT NULL CHECK (montant > 0),
                          moyen          VARCHAR(10) NOT NULL CHECK (moyen IN ('virement','cheque')),
                          date_emission  DATE NOT NULL,
                          date_paiement  DATE CHECK (date_paiement >= date_emission),
                          statut         VARCHAR(10) NOT NULL DEFAULT 'encaisse'
                              CHECK (statut IN ('encaisse','refuse')),   -- cheque refuse : marque, jamais supprime
                          enregistre_par INT NOT NULL REFERENCES utilisateur(id) ON DELETE RESTRICT,
                          enregistre_le  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX paiement_facture_idx ON paiement (facture_id);
CREATE INDEX paiement_enregistre_par_idx ON paiement (enregistre_par);

-- une piece emise (facture ou avoir) ne se modifie pas et ne se supprime pas.
-- Seuls son statut et les dates de statut peuvent changer (annulation, remboursement).

CREATE FUNCTION facture_immuable() RETURNS trigger AS $$

BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une facture ne se supprime pas, elle s''annule';
END IF;

    IF (NEW.type, NEW.reservation_id, NEW.remplace_id, NEW.avoir_de_id, NEW.numero,
        NEW.exposant_nom, NEW.exposant_adresse, NEW.montant_total, NEW.creee_par, NEW.emise_le)
     IS DISTINCT FROM
       (OLD.type, OLD.reservation_id, OLD.remplace_id, OLD.avoir_de_id, OLD.numero,
        OLD.exposant_nom, OLD.exposant_adresse, OLD.montant_total, OLD.creee_par, OLD.emise_le) THEN
    RAISE EXCEPTION 'Une facture emise ne se modifie pas';
END IF;
RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER facture_immuable BEFORE UPDATE OR DELETE ON facture
  FOR EACH ROW EXECUTE FUNCTION facture_immuable();

-- Les lignes d'une facture ne se modifient ni ne se suppriment.

CREATE FUNCTION facture_ligne_immuable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Une ligne de facture ne se modifie pas et ne se supprime pas';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER facture_ligne_immuable BEFORE UPDATE OR DELETE ON facture_ligne
  FOR EACH ROW EXECUTE FUNCTION facture_ligne_immuable();


-- Statut effectif d'une reservation
-- « considere absent » est calcule a la lecture : a partir du premier jour du festival,
-- un exposant reste sans reponse (pas contacte, contacte, en discussion) est considere absent.
-- Toute lecture du statut passe par cette vue.

CREATE VIEW v_reservation_statut AS
SELECT r.*,
       CASE WHEN f.date_debut <= CURRENT_DATE
           AND r.statut IN ('pas_contacte','contacte','discussion')
                THEN 'considere_absent' ELSE r.statut END AS statut_effectif
FROM reservation r
         JOIN festival f ON f.id = r.festival_id;