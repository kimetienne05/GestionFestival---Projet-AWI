-- Données de démonstration des jeux (développement seulement).
-- Chargé après festivals-demo.sql, qui crée les structures.

INSERT INTO type_jeu (libelle) VALUES ('Ambiance'), ('Experts'), ('Tout public');

INSERT INTO structure (nom, ville, est_editeur, est_distributeur)
VALUES ('Éditions Démo', 'Montpellier', TRUE, FALSE),
       ('Diffusion Démo', 'Lyon', FALSE, TRUE);

INSERT INTO jeu (nom, auteurs, editeur_id, distributeur_id, type_jeu_id,
                 age_min, age_max, nb_joueurs_min, nb_joueurs_max)
SELECT v.nom, v.auteurs, e.id, d.id, t.id, v.age_min, v.age_max, v.joueurs_min, v.joueurs_max
  FROM (VALUES
          ('Les Tuiles du Lez', 'A. Martin', 'Tout public', 8, NULL::int, 2, 4),
          ('Marché nocturne',   'B. Durand', 'Ambiance',    10, NULL::int, 3, 8),
          ('Comptoirs',         NULL,        'Experts',     14, NULL::int, 1, 4)
       ) AS v(nom, auteurs, type, age_min, age_max, joueurs_min, joueurs_max)
  JOIN type_jeu t ON t.libelle = v.type
  JOIN structure e ON e.nom = 'Éditions Démo'
  JOIN structure d ON d.nom = 'Diffusion Démo';