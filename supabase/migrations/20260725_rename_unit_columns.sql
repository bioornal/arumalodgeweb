-- =============================================================
-- Aruma Lodge — Migración de nombres de alojamientos y columnas
-- Pegar en: Supabase Dashboard → SQL Editor → New query → Run
-- =============================================================

-- 1. Renombrar las columnas de tarifas por noche en public.rate_settings
ALTER TABLE public.rate_settings RENAME COLUMN nightly_mberu TO nightly_amambay;
ALTER TABLE public.rate_settings RENAME COLUMN nightly_tatu TO nightly_irupe;

-- 2. Actualizar las reservas históricas (si las hubiera) con los nuevos identificadores y nombres
UPDATE public.reservations 
SET unit_id = 'amambay', unit_name = 'Departamento Amambay' 
WHERE unit_id = 'mberu' OR unit_name = 'Departamento Mberú';

UPDATE public.reservations 
SET unit_id = 'irupe', unit_name = 'Cabaña Irupé' 
WHERE unit_id = 'tatu' OR unit_name = 'Cabaña Tatú';

UPDATE public.reservations 
SET unit_name = 'Departamento Yvyrá' 
WHERE unit_id = 'yvyra' AND unit_name = 'Suite Yvyrá';
