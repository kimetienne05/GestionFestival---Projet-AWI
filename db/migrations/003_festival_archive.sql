-- 003 : archivage d'un festival.
-- Simple etiquette (decision de l'equipe du 27/11/2026) : un festival archive reste visible
-- dans la liste, avec un badge, et reste modifiable.
-- Migration additive (ADR-010) : la version precedente de l'API fonctionne encore sur ce schema.

ALTER TABLE festival ADD COLUMN est_archive BOOLEAN NOT NULL DEFAULT false;
