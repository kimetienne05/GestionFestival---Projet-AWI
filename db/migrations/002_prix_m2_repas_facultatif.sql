-- 002 : prix au m² des zones tarifaires, repas facultatif.
-- Migration additive (ADR-010) : la version précédente de l'API fonctionne encore sur ce schéma.

-- 1. Prix au m² d'une zone tarifaire (UC2 des notes du client).
--    Par défaut : prix de la table / 4,5 [à confirmer : les notes donnent aussi / 4, question ouverte n° 3].
--    Rempli par un déclencheur quand il n'est pas donné : les insertions existantes (seed, copie) restent valables.

ALTER TABLE zone_tarifaire ADD COLUMN prix_m2 NUMERIC(10,2) CHECK (prix_m2 >= 0);

UPDATE zone_tarifaire SET prix_m2 = round(prix_table / 4.5, 2);

ALTER TABLE zone_tarifaire ALTER COLUMN prix_m2 SET NOT NULL;

CREATE FUNCTION zone_tarifaire_prix_m2_par_defaut() RETURNS trigger AS $$
BEGIN
  IF NEW.prix_m2 IS NULL THEN
    NEW.prix_m2 := round(NEW.prix_table / 4.5, 2);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER zone_tarifaire_prix_m2
  BEFORE INSERT ON zone_tarifaire
  FOR EACH ROW EXECUTE FUNCTION zone_tarifaire_prix_m2_par_defaut();

-- 2. Repas facultatif : tous les festivals ne proposent pas de repas aux exposants.
--    prix_repas NULL = pas de repas pour ce festival.

ALTER TABLE festival ALTER COLUMN prix_repas DROP NOT NULL;
ALTER TABLE festival ALTER COLUMN prix_repas DROP DEFAULT;
