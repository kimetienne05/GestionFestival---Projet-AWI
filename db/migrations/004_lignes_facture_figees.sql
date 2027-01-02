-- 004 : aucune ligne ajoutée à une pièce déjà émise (ADR-007).
-- La migration 001 refuse de modifier ou de supprimer une facture et ses lignes, mais une ligne
-- ajoutée après coup changerait aussi le contenu d'une facture déjà envoyée.
-- Une pièce et ses lignes sont donc créées dans la même transaction.
-- Migration additive (ADR-010) : la version précédente de l'API fonctionne encore sur ce schéma.

-- now() est l'heure de début de la transaction : elle est égale à emise_le (valeur par défaut,
-- jamais modifiable) seulement dans la transaction qui a créé la pièce.

CREATE FUNCTION facture_ligne_meme_transaction() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM facture WHERE id = NEW.facture_id AND emise_le <> now()) THEN
    RAISE EXCEPTION 'Une ligne ne s''ajoute pas à une facture déjà émise';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER facture_ligne_meme_transaction BEFORE INSERT ON facture_ligne
  FOR EACH ROW EXECUTE FUNCTION facture_ligne_meme_transaction();
