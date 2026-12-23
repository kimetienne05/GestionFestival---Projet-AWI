-- db/seed/festivals-demo.sql
-- DONNEES DE DEMONSTRATION, pour le developpement seulement : jamais en production.
-- A lancer une fois, apres la migration 001_initial.sql, sur une base de developpement :
--   docker cp db/seed/festivals-demo.sql pg-dev:/tmp/
--   docker exec pg-dev psql -U postgres -d festival -v ON_ERROR_STOP=1 -1 -f /tmp/festivals-demo.sql
-- Trois festivals (un passe, un passe et complet, un a venir), leurs zones, des exposants
-- et des reservations dans plusieurs statuts, pour verifier le calcul des tables disponibles.

-- Compte technique, auteur des reservations de demonstration. Inactif : il ne peut pas se connecter
-- (son hache n'est pas un hache bcrypt valide).
INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, actif)
VALUES ('donnees.demo', '!compte-non-connectable', 4, FALSE)
ON CONFLICT (login) DO NOTHING;

-- Structures (ADR-011 : une seule table, des indicateurs cumulables)
INSERT INTO structure (nom, email, ville, est_editeur, est_distributeur, est_exposant, est_association) VALUES
  ('Éditions Lune Bleue',      'contact@lunebleue.example',  'Lyon',        TRUE,  FALSE, TRUE,  FALSE),
  ('Ludikraft',                'bonjour@ludikraft.example',  'Montpellier', TRUE,  FALSE, TRUE,  FALSE),
  ('Atelier Pions & Cie',     'atelier@pions.example',      'Nîmes',       TRUE,  FALSE, TRUE,  FALSE),
  ('Les Jeux du Phare',        'phare@jeux.example',         'Sète',        TRUE,  FALSE, TRUE,  FALSE),
  ('Dé Rouge Distribution',    'pro@derouge.example',        'Toulouse',    TRUE,  TRUE,  TRUE,  FALSE),
  ('Animajeux',                'equipe@animajeux.example',   'Montpellier', FALSE, FALSE, TRUE,  FALSE),
  ('Association Festival de jeux', 'asso@festival.example',  'Montpellier', FALSE, FALSE, TRUE,  TRUE);

-- Festivals : le dernier cree (2027) est le festival courant par defaut (UC1)
INSERT INTO festival (nom, lieu, date_debut, date_fin, surface_totale_m2, taille_table_m2, prix_repas, cree_le) VALUES
  ('Festival du Jeu 2026',        'Montpellier, Corum',         '2026-03-13', '2026-03-15', 3000, 4.0, 12.00, '2025-10-08 14:30:00+00'),
  ('Nuit du Jeu d''automne 2026', 'Montpellier, salle Pagézy',  '2026-10-17', '2026-10-17',  400, 4.0, 10.00, '2026-05-20 09:00:00+00'),
  ('Festival du Jeu 2027',        'Montpellier, Corum',         '2027-03-12', '2027-03-14', 3500, 4.0, 13.50, '2026-11-02 10:00:00+00');

-- Zones tarifaires (capacite en tables)
INSERT INTO zone_tarifaire (festival_id, nom, capacite, prix_table, remise_precommande_pct, date_limite_remise)
SELECT f.id, z.nom, z.capacite, z.prix, z.remise, z.limite::date
  FROM (VALUES
    (1, 'Festival du Jeu 2026',        'Grand hall',      110, 110.00, 10, '2025-12-31'),
    (2, 'Festival du Jeu 2026',        'Mezzanine',        40, 140.00,  0, NULL),
    (3, 'Nuit du Jeu d''automne 2026', 'Salle principale', 50,  60.00,  0, NULL),
    (4, 'Festival du Jeu 2027',        'Grand hall',      120, 120.00, 10, '2026-12-31'),
    (5, 'Festival du Jeu 2027',        'Mezzanine',        40, 150.00,  0, NULL),
    (6, 'Festival du Jeu 2027',        'Espace enfants',   30,  90.00,  5, '2027-01-15')
  ) AS z(rang, festival, nom, capacite, prix, remise, limite)
  JOIN festival f ON f.nom = z.festival
 ORDER BY z.rang;  -- garde l'ordre des zones (identifiants croissants)

-- Zones du plan du festival 2027
INSERT INTO zone_plan (festival_id, zone_tarifaire_id, nom, nb_tables)
SELECT f.id, zt.id, p.nom, p.nb
  FROM (VALUES ('Grand hall', 'Hall A', 60), ('Grand hall', 'Hall B', 60),
               ('Mezzanine', 'Mezzanine', 40), ('Espace enfants', 'Coin des petits', 30)) AS p(zone, nom, nb)
  JOIN festival f ON f.nom = 'Festival du Jeu 2027'
  JOIN zone_tarifaire zt ON zt.festival_id = f.id AND zt.nom = p.zone;

-- Reservations : (festival, exposant, statut, tables par zone)
-- Pour 2027 : seules les reservations actives comptent ; annulee et sera_absent liberent leurs tables.
INSERT INTO reservation (festival_id, exposant_id, createur_id, statut, facturable, validee_le)
SELECT f.id, s.id, u.id, r.statut, r.facturable, CASE WHEN r.statut = 'present' THEN now() END
  FROM (VALUES
    ('Festival du Jeu 2026',        'Éditions Lune Bleue',          'present',     TRUE),
    ('Festival du Jeu 2026',        'Ludikraft',                    'present',     TRUE),
    ('Nuit du Jeu d''automne 2026', 'Atelier Pions & Cie',         'present',     TRUE),
    ('Nuit du Jeu d''automne 2026', 'Association Festival de jeux', 'present',     FALSE),
    ('Festival du Jeu 2027',        'Éditions Lune Bleue',          'present',     TRUE),
    ('Festival du Jeu 2027',        'Ludikraft',                    'discussion',  TRUE),
    ('Festival du Jeu 2027',        'Atelier Pions & Cie',         'present',     TRUE),
    ('Festival du Jeu 2027',        'Les Jeux du Phare',            'annulee',     TRUE),
    ('Festival du Jeu 2027',        'Dé Rouge Distribution',        'sera_absent', TRUE),
    ('Festival du Jeu 2027',        'Animajeux',                    'contacte',    TRUE),
    ('Festival du Jeu 2027',        'Association Festival de jeux', 'present',     FALSE)
  ) AS r(festival, exposant, statut, facturable)
  JOIN festival f ON f.nom = r.festival
  JOIN structure s ON s.nom = r.exposant
  JOIN utilisateur u ON u.login = 'donnees.demo';

-- Tables reservees. Une demande en m2 garde sa surface et le nombre de tables deja converti,
-- arrondi au-dessus : 10 m2 avec des tables de 4 m2 = 3 tables (tablesPourSurface, cote API).
INSERT INTO reservation_zone (reservation_id, zone_tarifaire_id, nb_tables, surface_m2)
SELECT r.id, zt.id, t.nb, t.surface
  FROM (VALUES
    ('Festival du Jeu 2026',        'Éditions Lune Bleue',          'Grand hall',       60, NULL::numeric),
    ('Festival du Jeu 2026',        'Ludikraft',                    'Grand hall',       50, NULL),
    ('Festival du Jeu 2026',        'Ludikraft',                    'Mezzanine',        40, NULL),
    ('Nuit du Jeu d''automne 2026', 'Atelier Pions & Cie',         'Salle principale', 44, NULL),
    ('Nuit du Jeu d''automne 2026', 'Association Festival de jeux', 'Salle principale',  6, NULL),
    ('Festival du Jeu 2027',        'Éditions Lune Bleue',          'Grand hall',       30, NULL),
    ('Festival du Jeu 2027',        'Éditions Lune Bleue',          'Mezzanine',        34, NULL),
    ('Festival du Jeu 2027',        'Ludikraft',                    'Grand hall',       20, NULL),
    ('Festival du Jeu 2027',        'Ludikraft',                    'Mezzanine',         3, 10),
    ('Festival du Jeu 2027',        'Atelier Pions & Cie',         'Espace enfants',   12, NULL),
    ('Festival du Jeu 2027',        'Les Jeux du Phare',            'Grand hall',       15, NULL),
    ('Festival du Jeu 2027',        'Dé Rouge Distribution',        'Grand hall',        8, NULL),
    ('Festival du Jeu 2027',        'Association Festival de jeux', 'Grand hall',        6, NULL)
  ) AS t(festival, exposant, zone, nb, surface)
  JOIN festival f ON f.nom = t.festival
  JOIN structure s ON s.nom = t.exposant
  JOIN reservation r ON r.festival_id = f.id AND r.exposant_id = s.id
  JOIN zone_tarifaire zt ON zt.festival_id = f.id AND zt.nom = t.zone;

-- Resultat attendu (tables disponibles) :
--   Festival du Jeu 2027        : Grand hall 64 / 120, Mezzanine 3 / 40, Espace enfants 18 / 30 -> 85 / 190
--   Nuit du Jeu d'automne 2026  : Salle principale 0 / 50 -> complet
--   Festival du Jeu 2026        : Grand hall 0 / 110, Mezzanine 0 / 40 -> complet
