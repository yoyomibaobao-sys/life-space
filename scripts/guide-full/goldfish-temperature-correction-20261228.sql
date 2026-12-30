-- Follow-up to ecology-parameters-20261228.sql: distinguish routine goldfish
-- care temperature from the broader, reviewed cold-water husbandry range.
do $goldfish$
declare
 target uuid;
 lang text;
 doc jsonb;
 old_param jsonb;
 new_param jsonb;
 parameters jsonb;
 current_filters jsonb;
 source_url text := 'https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-coldwater-fish/how-to-look-after-goldfish-in-an-aquarium-fishtank/';
begin
 select g.id into strict target
 from public.guide_entries g join public.guide_sections s on s.id=g.section_id
 where g.category='insect_fish' and g.is_active and g.source='preset'
 and s.slug='fish_crustaceans' and g.name='金鱼';
 foreach lang in array array['zh','en'] loop
   select case lang when 'zh' then content_zh else content_en end into strict doc
   from private.guide_member_content where guide_id=target for update;
   old_param := case lang when 'zh' then '{"label":"参考水温范围","value":"20–24℃","note":"缸养金鱼"}'::jsonb else '{"label":"Reference water-temperature range","value":"20–24℃","note":"Aquarium goldfish"}'::jsonb end;
   new_param := case lang when 'zh' then '{"label":"参考水温范围","value":"4–25℃","note":"常温、淡水金鱼；OATA参考养护范围，并非全程最佳水温。原缸养日常参考20–24℃仍保留。低温季节活动与摄食可能减少，避免骤变和结冰；室外池塘需保持稳定水体与供氧。"}'::jsonb else '{"label":"Reference water-temperature range","value":"4–25℃","note":"Ambient/unheated freshwater goldfish; OATA husbandry reference, not an optimum throughout. The prior routine aquarium reference of 20–24°C remains. Activity and feeding may decline in cold weather; avoid abrupt changes and freezing, and maintain stable water and oxygen in outdoor ponds."}'::jsonb end;
   if jsonb_typeof(doc->'parameters') is distinct from 'array' or jsonb_typeof(doc->'sources') is distinct from 'array' then
     raise exception 'Invalid goldfish content %', lang;
   end if;
   if (select count(*) from jsonb_array_elements(doc->'parameters') p where p->>'label'=old_param->>'label') <> 1 then
     raise exception 'Goldfish parameter count mismatch %', lang;
   end if;
   if not exists (select 1 from jsonb_array_elements(doc->'parameters') p where p=old_param or p=new_param) then
     raise exception 'Unexpected goldfish temperature parameter %', lang;
   end if;
   select jsonb_agg(case when p=old_param then new_param else p end order by ord) into parameters
     from jsonb_array_elements(doc->'parameters') with ordinality as a(p,ord);
   doc := jsonb_set(doc,'{parameters}',parameters);
   if not exists (select 1 from jsonb_array_elements(doc->'sources') p where p->>'url'=source_url) then
     doc := jsonb_set(doc,'{sources}',doc->'sources' || jsonb_build_array(jsonb_build_object('title',case lang when 'zh' then 'OATA 金鱼常温饲养' else 'OATA Goldfish aquarium care' end,'url',source_url)));
   end if;
   if lang='zh' then update private.guide_member_content set content_zh=doc where guide_id=target and content_zh is distinct from doc;
   else update private.guide_member_content set content_en=doc where guide_id=target and content_en is distinct from doc;
   end if;
 end loop;
 select filters into strict current_filters from private.guide_member_filters where guide_id=target for update;
 if not (current_filters @> '{"temperature_regimes":["cool_ambient"],"water_types":["freshwater"]}') or
    current_filters->'temperature_regimes' <> '["cool_ambient"]'::jsonb or
    not ((current_filters @> '{"temperature_min_c":20,"temperature_max_c":24}') or (current_filters @> '{"temperature_min_c":4,"temperature_max_c":25}')) then
   raise exception 'Unexpected goldfish filter values';
 end if;
 update private.guide_member_filters set filters=filters || '{"temperature_min_c":4,"temperature_max_c":25}'::jsonb
 where guide_id=target and not (filters @> '{"temperature_min_c":4,"temperature_max_c":25}');
end
$goldfish$;
