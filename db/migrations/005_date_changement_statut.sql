-- 005 : date du dernier changement de statut d'une réservation (#31).
-- modifiee_le ne suffit pas : elle change à chaque modification du dossier.
-- NULL : le statut n'a pas changé depuis l'ouverture du dossier, ou a changé avant cette migration.
-- Migration additive (ADR-010) : la version précédente de l'API fonctionne encore sur ce schéma.

ALTER TABLE reservation ADD COLUMN statut_modifie_le TIMESTAMPTZ;

-- r.* est figé à la création d'une vue : on la recrée, à l'identique, pour qu'elle lise la colonne.
DROP VIEW v_reservation_statut;
CREATE VIEW v_reservation_statut AS
SELECT r.*,
       CASE WHEN f.date_debut <= CURRENT_DATE
           AND r.statut IN ('pas_contacte','contacte','discussion')
                THEN 'considere_absent' ELSE r.statut END AS statut_effectif
FROM reservation r
         JOIN festival f ON f.id = r.festival_id;
