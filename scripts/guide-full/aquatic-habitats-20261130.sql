-- Review candidate only. Do not run as part of application startup or an automatic deploy.
-- Scope: existing preset aquatic guides and private member-filter metadata only.
-- Before applying in any environment: save the existing filters for these exact IDs,
-- verify the identity/section/source, and obtain the environment-specific release approval.
-- All 25 guide identities reviewed. Empty arrays intentionally mean unverified, not unsuitable.
-- Broad entries such as native fish and crabs must not imply a single safe habitat.
-- Freshwater classifications for ambiguous aquarium plant names refer to the freshwater aquarium forms covered by the existing guide.
-- No new ranges, public content, permissions, or schema are changed.
-- Existing numeric water-temperature data are preserved. Empty classification arrays mean unknown.
BEGIN;
DO $aquatic_habitats$
DECLARE expected_count integer := 25; matched_count integer; affected_count integer;
BEGIN
  CREATE TEMP TABLE aquatic_habitat_candidate (guide_id uuid PRIMARY KEY, name text NOT NULL, section_slug text NOT NULL, patch jsonb NOT NULL) ON COMMIT DROP;
  INSERT INTO aquatic_habitat_candidate VALUES
  -- 水榕: Anubias barteri var. nana reference; Dennerle cultivation 22–28°C; Tropica freshwater aquarium layout.
  -- https://dennerleplants.com/en/plants/plantdetails/?id=27804
  ('aab5f86d-99bd-44ec-a6b1-5d9798919afb'::uuid, '水榕', 'aquatic_plants', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 宫廷草: Rotala rotundifolia reference; published tropical aquarium cultivation, not a claim of cold-water suitability.
  -- https://www.nature.com/articles/s41598-019-51508-y
  ('81b9b6dc-6c37-421c-a174-a7b49681133f'::uuid, '宫廷草', 'aquatic_plants', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 椒草: Cryptocoryne wendtii reference (not all Cryptocoryne); warm freshwater cultivation.
  -- https://tropica.com/en/guide/make-your-aquarium-a-success/
  ('d4f57495-819b-4e55-8dc2-25b9e76864a8'::uuid, '椒草', 'aquatic_plants', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 皇冠草: Echinodorus grisebachii 'Bleherae' reference; warm aquarium cultivation.
  -- https://dennerleplants.com/en/plants/plantdetails/Echinodorus-grisebachii-%27Bleherae%27-XXL-%28154%29/23002
  ('c6b28ebb-2d68-4aff-bdb8-f172ebdfcfdf'::uuid, '皇冠草', 'aquatic_plants', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 金鱼藻: Ceratophyllum demersum; source expressly supports unheated and tropical aquariums.
  -- https://www.aquariumcoop.com/blogs/aquarium/hornwort-care
  ('dfc2ca47-fab4-48a8-90ea-69668de953aa'::uuid, '金鱼藻', 'aquatic_plants', '{"temperature_regimes":["cool_ambient","tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 矮珍珠: Micranthemum callitrichoides 'Cuba' reference; freshwater aquarium cultivated plant, no cold-water classification.
  -- https://tropica.com/en/plants/plantdetails/Hemianthuscallitrichoides%27Cuba%27%28048BTC%29/4478
  ('00facbed-5844-45fd-bd2c-b433fa388a8d'::uuid, '矮珍珠', 'aquatic_plants', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 红蝴蝶: Rotala macrandra reference; cultivation in a heated freshwater aquarium; no assumption of cold-water tolerance.
  -- https://tropica.com/en/plants/plantdetails/4445/4445
  ('aa42aa30-a955-45c3-830b-993a58a5b091'::uuid, '红蝴蝶', 'aquatic_plants', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 莫斯: Taxiphyllum barbieri reference in the guide; label not intended to cover all mosses. Existing source uses 22–28°C; no broad cold-water classification yet.
  -- https://dennerleplants.com/en/plants/plantdetails/Taxiphyllum-barbieri-%2830192%29/23040
  ('f286230a-1d43-4a07-bfe8-29a1fbff08c7'::uuid, '莫斯', 'aquatic_plants', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 牛毛毡: Eleocharis pusilla freshwater aquarium reference; thermal class pending direct husbandry evidence.
  -- https://dennerleplants.co.uk/products/eleocharis-pusilla
  ('85b52b12-58f3-4146-bf2d-a47771f85387'::uuid, '牛毛毡', 'aquatic_plants', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb),
  -- 狐尾藻: Freshwater aquarium example Myriophyllum mattogrossense; guide expressly requires species confirmation; thermal class left unknown.
  -- https://dennerleplants.co.uk/products/myriophyllum-mattogrossense
  ('0b353757-3795-47d2-b68a-6d846dc57b93'::uuid, '狐尾藻', 'aquatic_plants', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb),
  -- 金鱼: OATA coldwater goldfish guide.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-coldwater-fish/how-to-look-after-goldfish-in-an-aquarium-fishtank/
  ('de176d6c-64a4-4eef-9188-3ad1fea4d557'::uuid, '金鱼', 'fish_crustaceans', '{"temperature_regimes":["cool_ambient"],"water_types":["freshwater"]}'::jsonb),
  -- 锦鲤: OATA pond fish guide names koi and seasonal water temperature.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-coldwater-fish/how-to-look-after-pond-fish/
  ('34f68064-efc9-4239-8ba5-820ef5d54474'::uuid, '锦鲤', 'fish_crustaceans', '{"temperature_regimes":["cool_ambient"],"water_types":["freshwater"]}'::jsonb),
  -- 孔雀鱼: OATA tropical freshwater guppy husbandry; brackish tolerance is not used as a recommended habitat label.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-fish/how-to-look-after-guppies-and-mollies/
  ('0b9d26d7-bf87-499b-819a-ab4e0c2089ab'::uuid, '孔雀鱼', 'fish_crustaceans', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 斗鱼: OATA tropical freshwater Betta care.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-fish/how-to-look-after-siamese-fighting-fish-bettas/
  ('331b8316-b71b-4c29-911a-c659b3b216c0'::uuid, '斗鱼', 'fish_crustaceans', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 红绿灯鱼: OATA tropical freshwater tetras.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-fish/how-to-look-after-tetras-and-pencilfish/
  ('1f892bb8-d0d3-43c5-b439-ed787bd3d6e3'::uuid, '红绿灯鱼', 'fish_crustaceans', '{"temperature_regimes":["tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 米虾: Common cherry shrimp example; OATA explicitly lists cherry shrimp for unheated aquariums, and tropical freshwater shrimp care. Confirm species-specific requirements.
  -- https://ornamentalfish.org/which-fish-does-oata-recommend-can-be-kept-in-unheated-aquariums/
  ('6a0c4742-cc89-437b-91ad-3a20f6b4a6d9'::uuid, '米虾', 'fish_crustaceans', '{"temperature_regimes":["cool_ambient","tropical"],"water_types":["freshwater"]}'::jsonb),
  -- 水晶虾: Freshwater bee/crystal shrimp reference; keep thermal classification pending species-specific husbandry.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-invertebrates/how-to-look-after-freshwater-shrimp-and-snails/
  ('d5962eb6-1045-41c5-8476-71127ba5d0b7'::uuid, '水晶虾', 'fish_crustaceans', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb),
  -- 海水鱼: Marine fish include tropical and cooler-water species. Do not infer thermal class from salinity.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-marine-fish/how-to-test-for-water-quality-in-a-marine-tank-aquarium/
  ('eaf057f0-9e6e-4ad8-9829-87580670c56f'::uuid, '海水鱼', 'fish_crustaceans', '{"temperature_regimes":[],"water_types":["marine"]}'::jsonb),
  -- 宝塔草: existing aquarium stem-plant guide; common name ambiguous; no temperature assertion.
  -- https://tropica.com/en/guide/get-the-right-start/supporting-plants/
  ('97761631-6aa4-4d47-992a-d1344a767814'::uuid, '宝塔草', 'aquatic_plants', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb),
  -- 浮萍: freshwater aquarium/pond forms; temperature differs by species.
  -- https://aquainfo.nl/en/c/aquarium-plants/scientific-plants/araceae/lemna/
  ('bf139762-c805-42e8-9f64-8da1ee220f2e'::uuid, '浮萍', 'aquatic_plants', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb),
  -- 绿菊: Green cabomba in the current English catalogue; Cabomba caroliniana freshwater reference.
  -- https://nas.er.usgs.gov/queries/FactSheet.aspx?SpeciesID=231
  ('d28504c6-24d8-4a67-9ef1-a95ead9cdb13'::uuid, '绿菊', 'aquatic_plants', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb),
  -- 蜈蚣草: aquatic Waterweed guide, not terrestrial fern; confirm species before temperature guidance.
  -- https://tropica.com/en/plants/plantdetails/Egeria-densa-%28058-BDT%29/4506
  ('a73c8f1a-6ebb-4a56-bf7c-b720b0762443'::uuid, '蜈蚣草', 'aquatic_plants', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb),
  -- 原生鱼: not a species; locality does not establish freshwater or temperature.
  ('a559472a-e26a-4b7f-b7c5-391029413e16'::uuid, '原生鱼', 'fish_crustaceans', '{"temperature_regimes":[],"water_types":[]}'::jsonb),
  -- 螃蟹: existing overview explicitly spans fresh, brackish and marine animals.
  -- Do not assign mutually incompatible habitat labels to an unspecified individual.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-invertebrates/how-to-look-after-crayfish-and-freshwater-crabs/
  ('4aa45004-1040-4ec5-8133-0fb3e12756e5'::uuid, '螃蟹', 'fish_crustaceans', '{"temperature_regimes":[],"water_types":[]}'::jsonb),
  -- 螯虾: crayfish freshwater husbandry; warm and cool species differ.
  -- https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-invertebrates/how-to-look-after-crayfish-and-freshwater-crabs/
  ('5dd39a21-29fd-4574-b3b2-70f6ec8ea0f3'::uuid, '螯虾', 'fish_crustaceans', '{"temperature_regimes":[],"water_types":["freshwater"]}'::jsonb);
  SELECT count(*) INTO matched_count
  FROM aquatic_habitat_candidate v
  JOIN public.guide_entries g ON g.id=v.guide_id AND g.name=v.name
  JOIN public.guide_sections s ON s.id=g.section_id AND s.slug=v.section_slug
  WHERE g.category='insect_fish' AND g.source='preset' AND g.is_active;
  IF matched_count <> expected_count THEN RAISE EXCEPTION 'Aquatic guide identity mismatch: % of %', matched_count, expected_count; END IF;

  -- Do not overwrite classifications added by another reviewed task.
  IF EXISTS (
    SELECT 1 FROM aquatic_habitat_candidate v JOIN private.guide_member_filters f ON f.guide_id=v.guide_id
    WHERE (f.filters ? 'temperature_regimes' AND f.filters->'temperature_regimes' IS DISTINCT FROM v.patch->'temperature_regimes')
       OR (f.filters ? 'water_types' AND f.filters->'water_types' IS DISTINCT FROM v.patch->'water_types')
  ) THEN RAISE EXCEPTION 'Existing reviewed habitat classifications conflict; inspect before applying'; END IF;

  INSERT INTO private.guide_member_filters AS f (guide_id, filters)
  SELECT guide_id, patch FROM aquatic_habitat_candidate
  ON CONFLICT (guide_id) DO UPDATE SET filters = f.filters || EXCLUDED.filters;
  GET DIAGNOSTICS affected_count = ROW_COUNT;
  IF affected_count <> expected_count THEN RAISE EXCEPTION 'Aquatic habitat count mismatch: % of %', affected_count, expected_count; END IF;
END $aquatic_habitats$;
COMMIT;
