-- db/seed/structures-contacts-demo.sql
-- DONNEES DE DEMONSTRATION, pour le developpement seulement : jamais en production.
-- Personnes fictives. A charger apres festivals-demo.sql, qui cree les structures :
-- db/init.sh lit les fichiers par ordre alphabetique, d'ou le nom de celui-ci.

INSERT INTO contact (structure_id, nom, prenom, tel_mobile, tel_fixe, fonction, email)
SELECT s.id, c.nom, c.prenom, c.mobile, c.fixe, c.fonction, c.email
  FROM (VALUES
    ('Éditions Lune Bleue',   'Garnier', 'Sophie', '06 00 00 00 01', '04 00 00 00 01', 'Responsable des salons', 'sophie.garnier@lunebleue.example'),
    ('Éditions Lune Bleue',   'Petit',   'Hugo',   NULL,             '04 00 00 00 02', 'Comptabilité',           'compta@lunebleue.example'),
    ('Ludikraft',             'Moreau',  'Lina',   '06 00 00 00 02', NULL,             'Gérante',                'lina@ludikraft.example'),
    ('Dé Rouge Distribution', 'Roux',    NULL,     NULL,             '05 00 00 00 01', 'Service commercial',     NULL)
  ) AS c(structure, nom, prenom, mobile, fixe, fonction, email)
  JOIN structure s ON s.nom = c.structure;
