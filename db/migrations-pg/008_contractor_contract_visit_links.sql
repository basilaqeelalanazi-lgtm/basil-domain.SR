-- 008_contractor_contract_visit_links.sql
ALTER TABLE contractors ADD COLUMN IF NOT EXISTS contact_person TEXT;
ALTER TABLE contractors ADD COLUMN IF NOT EXISTS cr_number TEXT;
ALTER TABLE contractors ADD COLUMN IF NOT EXISTS service_sites TEXT;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS contract_id INTEGER;

INSERT INTO sites (id, name_ar, name_en) VALUES ('Eye', 'مستشفى العيون التخصصي', 'Eye Specialist Hospital') ON CONFLICT (id) DO NOTHING;
INSERT INTO sites (id, name_ar, name_en) VALUES ('Dhahran', 'مستشفى الرعاية المديدة', 'Extended Care Hospital') ON CONFLICT (id) DO NOTHING;
