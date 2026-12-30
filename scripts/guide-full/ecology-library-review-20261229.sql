-- Reviewed additive ecology update. Apply after the 2026-12-28 parameter
-- and goldfish scripts. No deletion, renaming, ACL or project-data changes.
-- The 74 existing presets remain usable, including umbrella/observation guides.
do $ecology_review$
declare
  item record; lang text; target uuid; section_uuid uuid; doc jsonb; original jsonb;
  param jsonb; existing_param jsonb; src jsonb; new_filter jsonb; old_filter jsonb;
  current_entry public.guide_entries%rowtype;
begin
  -- Reviewed representative species, not all plants sold under a common name.
  -- A stable unheated indoor tank must still stay within the actual growth range.
  for item in select * from jsonb_to_recordset($plant_rows$[
    {"n":"莫斯","regime":"cool_ambient","species":"Taxiphyllum barbieri","range":"20–30℃","note":"适宜范围；较凉水中也能健康生长，附着固定，不把耐受极限当最佳温度。","note_en":"Growth reference; it also grows well in cooler water. Attach to hardscape; tolerance limits are not an optimum.","url":"https://www.flowgrow.de/db/aquaticplants/taxiphyllum-barbieri"},
    {"n":"水榕","regime":"cool_ambient","species":"Anubias barteri var. barteri","range":"22–26℃","note":"稳定常温缸达到参考范围即可；根茎不要埋入底床。冷水耐受到12℃不代表长期最佳。","note_en":"Stable unheated tanks may suit the growth range. Keep rhizomes above substrate; tolerance down to 12°C is not a growth optimum.","url":"https://www.flowgrow.de/db/aquaticplants/anubias-barteri-var-barteri"},
    {"n":"椒草","regime":"cool_ambient","species":"Cryptocoryne wendtii 'Green'","range":"22–26℃","note":"以温氏椒草绿叶型为例；常温稳定时不必固定加热，留意移栽融叶与新叶恢复。","note_en":"Example: green C. wendtii. Stable suitable room-temperature water need not be heated; monitor recovery after transplant melt.","url":"https://www.flowgrow.de/db/aquaticplants/cryptocoryne-wendtii-grun"},
    {"n":"皇冠草","regime":"cool_ambient","species":"Echinodorus grisebachii 'Bleherae'","range":"22–26℃","note":"稳定且达到参考范围的常温缸可用；成年叶丛很大，留足空间。","note_en":"An unheated stable tank within the growth range is suitable; allow ample space for the mature rosette.","url":"https://www.flowgrow.de/db/aquaticplants/echinodorus-grisebachii-bleherae"},
    {"n":"矮珍珠","regime":"cool_ambient","species":"Hemianthus callitrichoides 'Cuba'","range":"20–28℃","note":"约25℃生长较佳；需关注光照、供碳和贴地新芽，不因温度适合就降低其他要求。","note_en":"Around 25°C is preferred; monitor light, CO2 and new carpet growth separately.","url":"https://www.flowgrow.de/db/aquaticplants/hemianthus-callitrichoides-cuba"},
    {"n":"牛毛毡","regime":"cool_ambient","species":"Eleocharis acicularis","range":"20–25℃","note":"针叶牛毛毡参考；迷你型等需核对实际种名。可适应部分温带水域。","note_en":"Needle spikerush example; confirm the actual species of miniature forms. Also occurs in temperate waters.","url":"https://www.flowgrow.de/db/aquaticplants/eleocharis-acicularis"},
    {"n":"宫廷草","regime":"cool_ambient","species":"Rotala rotundifolia","range":"22–28℃","note":"圆叶节节菜型生长参考；温暖季节亦可在室外栽培，不能把4℃耐受下限当养护温度。","note_en":"Growth reference for R. rotundifolia; outdoor warm-season cultivation is possible. The 4°C tolerance limit is not a care target.","url":"https://www.flowgrow.de/db/aquaticplants/rotala-rotundifolia"},
    {"n":"红蝴蝶","regime":"tropical","species":"Rotala macrandra","range":"24–28℃","note":"高温生长参考；18℃属于耐受范围下端而非正常养护目标。强调光照与供碳。","note_en":"Warm growth reference; 18°C is a tolerance endpoint rather than a routine target. Monitor light and carbon supply.","url":"https://www.flowgrow.de/db/aquaticplants/rotala-macrandra"},
    {"n":"金鱼藻","regime":"cool_ambient","species":"Ceratophyllum demersum","range":"10–30℃","note":"适应范围广；温带来源可在池塘越冬，热带缸也可生长。只归常温。","note_en":"Broad growth reference; temperate populations can overwinter outdoors, and suitable tropical tanks also support growth. Ambient class only.","url":"https://www.flowgrow.de/db/aquaticplants/ceratophyllum-demersum"},
    {"n":"狐尾藻","regime":null,"species":"Myriophyllum mattogrossense","range":"23–25℃","note":"仅限该物种参考，狐尾藻属包含水温差异很大的种，不给泛称强制温区。","note_en":"Named species only; the genus includes very different temperature requirements. An ambiguous common name is not assigned a class.","url":"https://www.flowgrow.de/db/aquaticplants/myriophyllum-mattogrossense"},
    {"n":"宝塔草","regime":"cool_ambient","species":"Limnophila sessiliflora","range":null,"note":"","note_en":"","url":"https://www.flowgrow.de/db/aquaticplants/limnophila-sessiliflora"},
    {"n":"蜈蚣草","regime":"cool_ambient","species":"Egeria densa","range":null,"note":"","note_en":"","url":"https://www.flowgrow.de/db/aquaticplants/egeria-densa"},
    {"n":"浮萍","regime":"cool_ambient","species":"Lemna spp.","range":null,"note":"","note_en":"","url":"https://www.fao.org/fishery/docs/DOCUMENT/aquaculture/aq2008_09/root/i1141e.pdf#page=42"},
    {"n":"绿菊","regime":"cool_ambient","species":"Cabomba caroliniana var. caroliniana","range":null,"note":"","note_en":"","url":"https://www.flowgrow.de/db/aquaticplants/cabomba-caroliniana-var-caroliniana"}
  ]$plant_rows$::jsonb) as x(n text, regime text, species text, range text, note text, note_en text, url text)
  loop
    select g.* into strict current_entry from public.guide_entries g join public.guide_sections s on s.id=g.section_id
      where g.category='insect_fish' and g.source='preset' and g.is_active and s.slug='aquatic_plants' and g.name=item.n;
    target := current_entry.id;
    if current_entry.content ? 'parameters' or current_entry.content_en ? 'parameters' then raise exception 'Unexpected public override: %',item.n; end if;
    foreach lang in array array['zh','en'] loop
      select case lang when 'zh' then content_zh else content_en end into strict doc from private.guide_member_content where guide_id=target for update;
      original := doc;
      if jsonb_typeof(doc->'parameters') is distinct from 'array' or jsonb_typeof(doc->'sources') is distinct from 'array' then raise exception 'Invalid member content: %',item.n; end if;
      if item.range is not null then
        param := jsonb_build_object('label',case lang when 'zh' then '物种生长水温' else 'Named species growth temperature' end,'value',item.range,'note',item.species || ' · ' || case lang when 'zh' then item.note else item.note_en end);
        select value into existing_param from jsonb_array_elements(doc->'parameters') where value->>'label'=param->>'label';
        if existing_param is null then doc := jsonb_set(doc,'{parameters}',doc->'parameters' || jsonb_build_array(param));
        elsif existing_param <> param then raise exception 'Conflicting reviewed parameter: %',item.n; end if;
      end if;
      if not exists(select 1 from jsonb_array_elements(doc->'sources') where value->>'url'=item.url) then
        doc := jsonb_set(doc,'{sources}',doc->'sources' || jsonb_build_array(jsonb_build_object('title',item.species,'url',item.url)));
      end if;
      if doc is distinct from original then
        if lang='zh' then update private.guide_member_content set content_zh=doc where guide_id=target;
        else update private.guide_member_content set content_en=doc where guide_id=target; end if;
      end if;
    end loop;
    new_filter := jsonb_build_object('temperature_regimes', case when item.regime is null then '[]'::jsonb else jsonb_build_array(item.regime) end,'water_types',jsonb_build_array('freshwater'));
    select filters into old_filter from private.guide_member_filters where guide_id=target for update;
    if found and (jsonb_typeof(old_filter) is distinct from 'object' or (old_filter ? 'water_types' and old_filter->'water_types' not in ('[]'::jsonb,'["freshwater"]'::jsonb,'null'::jsonb))) then
      raise exception 'Unexpected water type before review: %',item.n;
    end if;
    insert into private.guide_member_filters(guide_id,filters) values(target,new_filter)
      on conflict(guide_id) do update set filters=private.guide_member_filters.filters || excluded.filters
      where private.guide_member_filters.filters is distinct from (private.guide_member_filters.filters || excluded.filters);
  end loop;

  -- Normalize only explicitly dual-classified preset ecology entries; unknown
  -- and distinct salinity alternatives remain untouched. Member filters only.
  update private.guide_member_filters f set filters=jsonb_set(f.filters,'{temperature_regimes}','["cool_ambient"]'::jsonb)
    from public.guide_entries g where g.id=f.guide_id and g.category='insect_fish' and g.source='preset' and g.is_active
      and f.filters->'temperature_regimes' @> '["cool_ambient","tropical"]'::jsonb;

  -- Add specific entries; the broad 龟/蛇/蜥蜴, 海水鱼, 原生鱼 and 甲虫
  -- keep their existing identifiers, descriptions and linked projects.
  for item in select * from jsonb_to_recordset($new_rows$[
    {"n":"鳗草","en":"Eelgrass","slug":"aquatic_plants","template":"aquatic_plant","sort":150,"zh":"海水开花植物，根植底泥；适合记录温带近岸海草床。","summary_en":"Temperate marine flowering plant rooted in sediment; observe coastal seagrass beds.","p":[["物种","Species","Zostera marina","Zostera marina"],["水域类型","Water type","海水及河口","Marine and estuarine"],["温度类型","Temperature class","常温（温带）","Ambient (temperate)"],["光照与底质","Light and substrate","透光浅水、可扎根底泥","Clear shallow water with rooting sediment"]],"z":["以合法原地观察为主，记录水深、水温、盐度和叶丛变化。","勿把海草当作海藻固定在岩石上；避免破坏野生海草床。"],"e":["Prioritise lawful in-situ observation; log depth, temperature, salinity and leaf growth.","Do not treat rooted seagrass as rock-attached algae or damage natural beds."],"f":{"temperature_regimes":["cool_ambient"],"water_types":["marine"],"growth_form":"rooted"},"url":"https://www.fisheries.noaa.gov/west-coast/habitat-conservation/seagrass-west-coast"},
    {"n":"海葡萄","en":"Sea grapes","slug":"aquatic_plants","template":"aquatic_plant","sort":160,"zh":"暖水大型绿藻，对盐度变化敏感；与真正海草区分。","summary_en":"Warm-water marine macroalga sensitive to salinity changes, distinct from seagrass.","p":[["物种","Species","Caulerpa lentillifera","Caulerpa lentillifera"],["水域类型","Water type","海水","Marine"],["参考水温范围","Reference water-temperature range","25–30℃","25–30℃"],["盐度","Salinity","30–35‰（池塘养殖参考）","30–35 ppt (pond reference)"]],"z":["使用稳定盐度的海水环境，记录新匍匐枝和变色情况。","FAO数值来自池塘养殖，不直接套用缸体投肥或密度；不得排放至自然水体。"],"e":["Maintain stable seawater salinity and record new stolons and discoloration.","FAO ranges are from pond cultivation, not aquarium fertiliser or stocking instructions; never release into waterways."],"f":{"temperature_regimes":["tropical"],"water_types":["marine"],"temperature_min_c":25,"temperature_max_c":30},"url":"https://www.fao.org/4/y4765e/y4765e0b.htm"},
    {"n":"白云金丝鱼","en":"White cloud mountain minnow","slug":"fish_crustaceans","template":"aquatic_animal","sort":120,"zh":"常温淡水群游鱼，重视溶氧、稳定水质及游动空间。","summary_en":"Unheated freshwater shoaling fish; oxygen, stable water and swimming space matter.","p":[["物种","Species","Tanichthys albonubes","Tanichthys albonubes"],["水域类型","Water type","淡水","Freshwater"],["参考水温范围","Reference water-temperature range","17–23℃","17–23℃"],["pH","pH","6.5–8.0","6.5–8.0"],["氨和亚硝酸盐","Ammonia and nitrite","均为0 mg/L","Both 0 mg/L"]],"z":["成熟过滤缸内至少5条群养，保留植物庇护区和游动空间。","记录水温、溶氧与摄食，不和可能吞食小鱼的大型鱼混养。"],"e":["Keep a shoal of at least five in a mature filtered tank with plant cover and swimming space.","Track temperature, oxygen and feeding; avoid large predatory tank mates."],"f":{"temperature_regimes":["cool_ambient"],"water_types":["freshwater"],"temperature_min_c":17,"temperature_max_c":23},"url":"https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-coldwater-fish/how-to-pick-and-look-after-fish-in-unheated-aquariums-tanks/"},
    {"n":"小丑鱼","en":"Clownfish","slug":"fish_crustaceans","template":"aquatic_animal","sort":130,"zh":"热带海水鱼，先稳定盐度和循环过滤，再考虑配对与混养。","summary_en":"Tropical marine fish; establish stable salinity and mature filtration before pairing or mixing.","p":[["水域类型","Water type","海水","Marine"],["参考水温范围","Reference water-temperature range","24–26℃","24–26℃"],["比重","Specific gravity","1.020–1.025（鱼缸参考）","1.020–1.025 (fish-only reference)"],["pH","pH","7.9–8.3","7.9–8.3"],["氨和亚硝酸盐","Ammonia and nitrite","均为0 mg/L","Both 0 mg/L"]],"z":["新缸完成循环、确认氨和亚硝酸盐归零再逐步入鱼。","蒸发补淡水而非盐水；珊瑚混养需另核其更严格水质。"],"e":["Cycle the tank and confirm ammonia and nitrite are zero before gradually stocking.","Top up evaporation with fresh water rather than saltwater; check reef-specific parameters separately."],"f":{"temperature_regimes":["tropical"],"water_types":["marine"],"temperature_min_c":24,"temperature_max_c":26},"url":"https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-marine-fish/how-to-look-after-clown-fish/"},
    {"n":"水龟","en":"Aquatic turtles","slug":"reptiles","template":"reptile","sort":40,"zh":"以水域活动为主，按物种配置水温、水深、过滤及可离水区域。","summary_en":"Primarily aquatic turtles; set water depth, temperature, filtration and land access by species.","p":[["温度","Temperature","分测水温、晒台及冷暖区，数值按具体物种","Measure water, basking and thermal gradient; use species-specific ranges"],["水域类型","Water type","先确定实际物种及水域","Identify the species and aquatic habitat first"]],"z":["不要用统一水温或水深套用所有水龟；按游泳能力设置出水坡。","保留干燥晒背区域，按物种配置UVB与防烫热源。"],"e":["Avoid universal water depth or temperature; provide an exit suited to swimming ability.","Provide a dry basking area, species-appropriate UVB and guarded heating."],"f":{},"url":"https://www.msdvetmanual.com/all-other-pets/reptiles/housing-of-reptiles"},
    {"n":"半水龟","en":"Semi-aquatic turtles","slug":"reptiles","template":"reptile","sort":50,"zh":"水陆环境均重要，尤其关注出入水便利性和陆地湿度。","summary_en":"Both aquatic and terrestrial habitats matter, including access between them and land humidity.","p":[["温度","Temperature","分测水温、陆区冷暖端及晒点","Measure water, cool and warm land zones and basking point"],["湿度与水深","Humidity and water depth","按物种与游泳能力设置","Species and swimming-ability specific"]],"z":["不能将半水型物种直接等同深水型水龟。","观察实际用水和陆地活动比例，调整遮蔽物与出水通道。"],"e":["Do not treat every semi-aquatic species as a deep-water swimmer.","Observe water and land use; adjust shelters and exits."],"f":{},"url":"https://www.msdvetmanual.com/all-other-pets/reptiles/housing-of-reptiles"},
    {"n":"陆龟","en":"Tortoises","slug":"reptiles","template":"reptile","sort":60,"zh":"陆栖龟类，分别管理冷暖区、晒背光照、基质及饮水。","summary_en":"Terrestrial turtles; manage thermal zones, basking light, substrate and drinking water separately.","p":[["环境温度","Ambient temperature","按物种和年龄设冷热端，不使用统一水温","Set gradient by species and age; no universal water temperature"],["湿度","Humidity","按物种原栖息地与幼体需求核对","Check native habitat and juvenile needs"]],"z":["提供可自行进出的浅饮水盘而非深水缸。","设置防烫热源、可躲藏区域和合适UVB，禁止盲目冬眠。"],"e":["Provide a shallow accessible drinking dish instead of a deep aquarium.","Use guarded heat, hides and appropriate UVB; never impose hibernation without species-specific assessment."],"f":{},"url":"https://www.msdvetmanual.com/all-other-pets/reptiles/housing-of-reptiles"},
    {"n":"巴西龟","en":"Red-eared slider","slug":"reptiles","template":"reptile","sort":70,"zh":"红耳龟，淡水半水栖；需可完全离水的晒台及UVB。","summary_en":"Freshwater semi-aquatic red-eared slider; needs fully dry basking access and UVB.","p":[["物种","Species","Trachemys scripta elegans","Trachemys scripta elegans"],["水域类型","Water type","淡水","Freshwater"],["水温","Water temperature","24–29℃（VCA日常参考）","24–29°C (VCA routine reference)"],["晒台温度","Basking area temperature","24–31℃（VCA参考）","24–31°C (VCA reference)"]],"z":["设置有防护的加热器和易上岸晒台，分别测水温与晒台温度。","充分过滤、及时去残饵，换水避免骤变；不放生。"],"e":["Use guarded heat and an accessible dry basking platform; measure water and basking separately.","Filter adequately, remove food waste, avoid abrupt changes and never release into the wild."],"f":{"water_types":["freshwater"]},"url":"https://vcahospitals.com/know-your-pet/turtles-aquatic-housing"},
    {"n":"玉米蛇","en":"Corn snake","slug":"reptiles","template":"reptile","sort":80,"zh":"人工合法来源个体；环境须具冷端、暖端及躲藏区。","summary_en":"Lawfully sourced captive animal; needs distinct warm and cool areas and hides.","p":[["物种","Species","Pantherophis guttatus","Pantherophis guttatus"],["暖端晒点","Warm basking zone","28–30℃","28–30℃"],["冷端","Cool end","20–24℃","20–24℃"],["夜间温度","Night temperature","16–20℃（RSPCA参考）","16–20°C (RSPCA reference)"]],"z":["设置控温防烫设备及锁扣，冷热两端各有躲藏；逐日测温。","记录蜕皮和摄食，清洁饮水，异常及时联系异宠兽医。"],"e":["Use a thermostat, guarded heat and secure locks, with hides at both ends; record temperature daily.","Track shedding and feeding, maintain drinking water and consult an exotics veterinarian for abnormalities."],"f":{},"url":"https://science.rspca.org.uk/en/web/rspca/adviceandwelfare/pets/other/cornsnake"},
    {"n":"豹纹守宫","en":"Leopard gecko","slug":"reptiles","template":"reptile","sort":90,"zh":"陆栖蜥蜴，干燥通风环境及局部湿躲避；分端测温。","summary_en":"Terrestrial gecko requiring a dry ventilated enclosure, humid hide and measured thermal zones.","p":[["物种","Species","Eublepharis macularius","Eublepharis macularius"],["暖端晒点","Warm basking zone","28–30℃","28–30℃"],["冷端","Cool end","24–26℃","24–26℃"],["相对湿度","Relative humidity","30–40%，另设湿躲避","30–40%, with a humid hide"]],"z":["用控温装置及两个温度测点，定期检查湿躲避。","记录蜕皮、体重和摄食；异常不自行用药。"],"e":["Use thermostatic control and two temperature measurement points; check humid hide regularly.","Track shedding, weight and feeding; seek veterinary guidance for abnormalities."],"f":{},"url":"https://www.rspca.org.uk/adviceandwelfare/pets/other/leopardgecko"},
    {"n":"七星瓢虫","en":"Seven-spotted lady beetle","slug":"insects","template":"insect","sort":140,"zh":"食蚜益虫，观察卵、幼虫、蛹和成虫，保护本地栖息环境。","summary_en":"Beneficial aphid predator; observe its life stages and protect local habitat.","p":[["物种","Species","Coccinella septempunctata","Coccinella septempunctata"],["观察条件","Observation conditions","春至秋，记录叶面温度、气候和蚜虫数量","Spring to autumn; record leaf temperature, weather and aphid abundance"]],"z":["在蚜虫群附近记录成虫和幼虫，避免将幼虫误作害虫清除。","保护花源和越冬处，避免广谱杀虫剂；不贸然引进外地种群。"],"e":["Record both adults and larvae near aphid colonies; do not mistake larvae for pests.","Protect floral resources and overwintering sites; avoid broad-spectrum insecticides and unreviewed introductions."],"f":{},"url":"https://apps.extension.umn.edu/garden/diagnose/insect/general-curiosity-insects/beetles/small/sevenspotted-lady-beetle.html"},
    {"n":"墨西哥钝口螈","en":"Axolotl","slug":"amphibians","template":"amphibian","sort":50,"zh":"终生水栖的冷水两栖动物，夏季尤其注意降温，不能按普通热带鱼养护。","summary_en":"Permanently aquatic cool-water amphibian; avoid summer overheating and tropical-fish conditions.","p":[["物种","Species","Ambystoma mexicanum","Ambystoma mexicanum"],["水域类型","Water type","淡水","Freshwater"],["适宜水温","Preferred water temperature","15–18℃（肯塔基大学）","15–18°C (University of Kentucky)"],["高温风险","Heat risk","避免超过约22℃，必要时用制冷设备","Avoid exceeding about 22°C; use cooling if necessary"]],"z":["使用成熟过滤、低水流和遮蔽物，避免强光与温度骤升。","记录水温和外鳃状态，保留单独饲养条件；仅选择合法来源，不放生。"],"e":["Use mature filtration, gentle flow and shelters; avoid strong light and rapid warming.","Track temperature and external gills, allow individual housing; choose lawful sources and never release."],"f":{"water_types":["freshwater"]},"url":"https://ambystoma.uky.edu/education/guide-to-axolotl-husbandry/"}
  ]$new_rows$::jsonb) as x(n text,en text,slug text,template text,sort int,zh text,summary_en text,p jsonb,z jsonb,e jsonb,f jsonb,url text)
  loop
    select id into strict section_uuid from public.guide_sections where category='insect_fish' and slug=item.slug;
    select * into current_entry from public.guide_entries where category='insect_fish' and normalized_name=public.normalize_guide_name(item.n);
    if found then
      -- Never overwrite a pre-existing approved or independently edited guide.
      if current_entry.source <> 'preset' or current_entry.section_id <> section_uuid or current_entry.name <> item.n or current_entry.summary is distinct from item.zh or current_entry.summary_en is distinct from item.summary_en then
        raise exception 'Conflicting existing new-guide name: %',item.n;
      end if;
      target := current_entry.id;
    else
      insert into public.guide_entries(category,name,normalized_name,source,section_id,name_en,summary,summary_en,content_template,content,content_en,sort_order,is_active)
        values('insect_fish',item.n,public.normalize_guide_name(item.n),'preset',section_uuid,item.en,item.zh,item.summary_en,item.template,'{}','{}',item.sort,true) returning id into target;
    end if;
    foreach lang in array array['zh','en'] loop
      select jsonb_build_object('overview',case lang when 'zh' then item.zh else item.summary_en end,
        'parameters',jsonb_agg(jsonb_build_object('label',p->>case lang when 'zh' then 0 else 1 end,'value',p->>case lang when 'zh' then 2 else 3 end) order by ord),
        'cycle',null,'sections',jsonb_build_array(jsonb_build_object('title',case lang when 'zh' then '养护与观察' else 'Care and observation' end,'items',case lang when 'zh' then item.z else item.e end)),
        'cautions','[]'::jsonb,'sources',jsonb_build_array(jsonb_build_object('title',case lang when 'zh' then item.n || ' · 资料来源' else item.en || ' · Reference' end,'url',item.url))) into doc
        from jsonb_array_elements(item.p) with ordinality a(p,ord);
      if lang='zh' then original := doc; else src := doc; end if;
    end loop;
    insert into private.guide_member_content(guide_id,content_zh,content_en) values(target,original,src) on conflict(guide_id) do nothing;
    if not exists(select 1 from private.guide_member_content where guide_id=target and content_zh=original and content_en=src) then raise exception 'Conflicting new guide member content: %',item.n; end if;
    insert into private.guide_member_filters(guide_id,filters) values(target,item.f) on conflict(guide_id) do nothing;
    if not exists(select 1 from private.guide_member_filters where guide_id=target and filters=item.f) then raise exception 'Conflicting new guide filters: %',item.n; end if;
  end loop;
end
$ecology_review$;
