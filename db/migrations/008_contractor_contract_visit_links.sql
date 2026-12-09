-- 008_contractor_contract_visit_links.sql
ALTER TABLE contractors ADD COLUMN contact_person TEXT;
ALTER TABLE contractors ADD COLUMN cr_number TEXT;
ALTER TABLE contractors ADD COLUMN service_sites TEXT;
ALTER TABLE visits ADD COLUMN contract_id INTEGER;

INSERT OR IGNORE INTO sites (id, name_ar, name_en) VALUES ('Eye', 'مستشفى العيون التخصصي', 'Eye Specialist Hospital');
INSERT OR IGNORE INTO sites (id, name_ar, name_en) VALUES ('Dhahran', 'مستشفى الرعاية المديدة', 'Extended Care Hospital');
