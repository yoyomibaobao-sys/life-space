-- Member-only ecology guide data. Run separately from APK release.
-- Match preset + section + name, never copy environment-specific UUIDs.
-- Ranges for example species in mixed groups are detail-only.
do $ecology$
declare
  item record;
  target uuid;
  lang text;
  doc jsonb;
  original jsonb;
  param jsonb;
  params jsonb;
  prior jsonb;
  current_filters jsonb;
  overrides jsonb;
  processed integer := 0;
  seen uuid[] := '{}';
begin
  for item in
    select * from jsonb_to_recordset($rows$
[
{"n":"乌鸫","slug":"birds","zh":[{"label":"环境温度","value":"记录观察点的气温、日照和时段，区分成鸟与幼鸟"}],"en":[{"label":"Ambient temperature","value":"Log local air temperature, sun exposure and time. Distinguish adults from young"}],"filter":{}},
{"n":"兔","slug":"backyard_animals","zh":[{"label":"环境温度","value":"10–20℃","note":"宠物兔生活区域，避开直晒。"}],"en":[{"label":"Ambient temperature","value":"10–20℃","note":"Pet rabbit housing, out of direct sunlight."}],"filter":{},"url":"https://science.rspca.org.uk/en/web/rspca/adviceandwelfare/pets/rabbits/environment"},
{"n":"原生鱼","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"按原产水域和季节核对"},{"label":"水域类型","value":"按原生水域确认盐度，原生不等于淡水"}],"en":[{"label":"Reference water-temperature range","value":"Check the native habitat and season"},{"label":"Water type","value":"Check native salinity before choosing the tank"}],"filter":{}},
{"n":"喜鹊","slug":"birds","zh":[{"label":"环境温度","value":"记录观察点的气温、日照和时段，区分成鸟与幼鸟"}],"en":[{"label":"Ambient temperature","value":"Log local air temperature, sun exposure and time. Distinguish adults from young"}],"filter":{}},
{"n":"孔雀鱼","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"20–28℃","note":"Poecilia reticulata"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"20–28℃","note":"Poecilia reticulata"},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":20,"temperature_max_c":28},"url":"https://www.fishkeeper.co.uk/fish/freshwater/livebearers/guppy-"},
{"n":"宝塔草","slug":"aquatic_plants","zh":[{"label":"参考水温范围","value":"20–26℃","note":"仅适用于 Limnophila sessiliflora"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"20–26℃","note":"For Limnophila sessiliflora only"},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":20,"temperature_max_c":26},"url":"https://www.flowgrow.de/db/aquaticplants/limnophila-sessiliflora"},
{"n":"宫廷草","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"斑鸠","slug":"birds","zh":[{"label":"环境温度","value":"记录观察点的气温、日照和时段，区分成鸟与幼鸟"}],"en":[{"label":"Ambient temperature","value":"Log local air temperature, sun exposure and time. Distinguish adults from young"}],"filter":{}},
{"n":"斗鱼","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"24–26℃","note":"泰国斗鱼（Betta splendens）日常饲养参考；全年稳定加温，用缸内温度计确认，室温不能代替水温。8℃不适合越冬。"},{"label":"水域类型","value":"淡水"},{"label":"养护重点","value":"加热棒和温度计稳定水温，水面留空气间隙，避免强水流。"}],"en":[{"label":"Reference water-temperature range","value":"24–26℃","note":"Routine care for Siamese fighting fish (Betta splendens). Heat year-round and check the tank with a thermometer, not room temperature. 8℃ is unsuitable for overwintering."},{"label":"Water type","value":"Freshwater"},{"label":"Care essentials","value":"Maintain stable temperature with a heater and thermometer, allow air above the water, and avoid strong currents."}],"filter":{"temperature_min_c":24,"temperature_max_c":26},"url":"https://kb.rspca.org.au/categories/companion-animals/fish/how-should-i-care-for-my-siamese-fighting-fish"},
{"n":"树蛙","slug":"amphibians","zh":[{"label":"环境温度","value":"分开记录水生期水温与陆栖期躲藏处气温，按物种核对"}],"en":[{"label":"Ambient temperature","value":"Track aquatic water and terrestrial shelter temperatures separately by species and stage"}],"filter":{}},
{"n":"椒草","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"毛毛虫","slug":"insects","zh":[{"label":"环境温度","value":"记录寄主或停栖处气温、日照及发育阶段"}],"en":[{"label":"Ambient temperature","value":"Log air temperature and sun exposure at the host or perch, with life stage"}],"filter":{}},
{"n":"水晶虾","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"18–25℃","note":"红水晶虾"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"18–25℃","note":"Crystal red shrimp"},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":18,"temperature_max_c":25},"url":"https://www.fishkeeper.co.uk/fish/freshwater/miscellaneous/crystal-red-shrimp"},
{"n":"水榕","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"河蚌","slug":"mollusks","zh":[{"label":"参考水温范围","value":"测蚌所在深度的水温，按种类与发育阶段核对"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"Measure at mussel depth and check species and life stage"},{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"洋葱螺","slug":"mollusks","zh":[{"label":"参考水温范围","value":"22–28℃","note":"限 Vittina semiconica，入缸前确认原缸盐度。"},{"label":"水域类型","value":"淡水、汽水（半咸水）或海水，按来源确认"}],"en":[{"label":"Reference water-temperature range","value":"22–28℃","note":"Vittina semiconica only. Check salinity in the source tank first."},{"label":"Water type","value":"Fresh, brackish or marine. Match source salinity"}],"filter":{},"url":"https://www.zoopet.com/skaldjur/skaldjur.php?NR=146"},
{"n":"浮萍","slug":"aquatic_plants","zh":[{"label":"参考水温范围","value":"17.5–30℃","note":"多数浮萍快速生长的参考区间，不同种和品系有差异。"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"17.5–30℃","note":"Growth reference for many duckweeds. Species and strains vary."},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":17.5,"temperature_max_c":30},"url":"https://www.fao.org/fishery/docs/DOCUMENT/aquaculture/aq2008_09/root/i1141e.pdf#page=42"},
{"n":"海水鱼","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"24–26℃","note":"以热带海水神仙鱼为例，不适用于冷水海鱼。"},{"label":"水域类型","value":"海水"}],"en":[{"label":"Reference water-temperature range","value":"24–26℃","note":"Example for tropical marine angelfish only. Not for cold-water species."},{"label":"Water type","value":"Marine"}],"filter":{},"url":"https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-marine-fish/how-to-look-after-angelfish/"},
{"n":"海螺","slug":"mollusks","zh":[{"label":"参考水温范围","value":"先分清温带和热带种，再按原海域核对"},{"label":"水域类型","value":"海水"}],"en":[{"label":"Reference water-temperature range","value":"Check the source region and distinguish temperate from tropical species"},{"label":"Water type","value":"Marine"}],"filter":{}},
{"n":"燕子","slug":"birds","zh":[{"label":"环境温度","value":"记录观察点的气温、日照和时段，区分成鸟与幼鸟"}],"en":[{"label":"Ambient temperature","value":"Log local air temperature, sun exposure and time. Distinguish adults from young"}],"filter":{}},
{"n":"牛","slug":"backyard_animals","zh":[{"label":"环境温度","value":"在牛体高度测气温，同时记录湿度和通风情况"}],"en":[{"label":"Ambient temperature","value":"Measure air at animal height along with humidity and airflow"}],"filter":{}},
{"n":"牛毛毡","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"狐尾藻","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"猪","slug":"backyard_animals","zh":[{"label":"环境温度","value":"分别测仔猪保温区和母猪休息区"}],"en":[{"label":"Ambient temperature","value":"Check piglet creep and sow resting areas separately"}],"filter":{}},
{"n":"田螺","slug":"mollusks","zh":[{"label":"参考水温范围","value":"按物种和季节核对底层水温"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"Check bottom water for the species and season"},{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"甲虫","slug":"insects","zh":[{"label":"环境温度","value":"确认种类和栖息层，测实际栖息处温度与湿度"}],"en":[{"label":"Ambient temperature","value":"Identify species and microhabitat. Measure local temperature and humidity"}],"filter":{}},
{"n":"白头鹎","slug":"birds","zh":[{"label":"环境温度","value":"记录观察点的气温、日照和时段，区分成鸟与幼鸟"}],"en":[{"label":"Ambient temperature","value":"Log local air temperature, sun exposure and time. Distinguish adults from young"}],"filter":{}},
{"n":"皇冠草","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"矮珍珠","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"米虾","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"12–28℃","note":"樱花虾（Neocaridina davidi）饲养参考范围，避免骤变。"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"12–28℃","note":"Cherry shrimp (Neocaridina davidi). Avoid rapid changes."},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":12,"temperature_max_c":28},"url":"https://www.fishkeeper.co.uk/fish/freshwater/miscellaneous/cherry-shrimp"},
{"n":"红绿灯鱼","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"21–25℃","note":"普通红绿灯（Paracheirodon innesi）"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"21–25℃","note":"Neon tetra (Paracheirodon innesi)"},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":21,"temperature_max_c":25},"url":"https://www.seriouslyfish.com/species/paracheirodon-innesi"},
{"n":"红蝴蝶","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"绿菊","slug":"aquatic_plants","zh":[{"label":"参考水温范围","value":"20–25℃","note":"Cabomba caroliniana var. caroliniana"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"20–25℃","note":"Cabomba caroliniana var. caroliniana"},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":20,"temperature_max_c":25},"url":"https://www.flowgrow.de/db/aquaticplants/cabomba-caroliniana-var-caroliniana"},
{"n":"羊","slug":"backyard_animals","zh":[{"label":"环境温度","value":"区分初生羔羊、刚剪毛和带毛成羊，记录风雨"}],"en":[{"label":"Ambient temperature","value":"Distinguish newborn, shorn and fleeced sheep. Record wind and rain"}],"filter":{}},
{"n":"苹果螺","slug":"mollusks","zh":[{"label":"参考水温范围","value":"15–28℃","note":"仅供 Pomacea 属参考，不适用于同名的扁卷螺。"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"15–28℃","note":"Pomacea only. Does not apply to ramshorn snails."},{"label":"Water type","value":"Freshwater"}],"filter":{},"url":"https://www.fishkeeper.co.uk/fish/freshwater/miscellaneous/apple-snail"},
{"n":"莫斯","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"蚂蚁","slug":"insects","zh":[{"label":"环境温度","value":"地下阶段测所在土层温度，地表活动时记录近地气温"}],"en":[{"label":"Ambient temperature","value":"Measure soil at occupied depth underground and near-ground air during surface activity"}],"filter":{}},
{"n":"蚯蚓","slug":"insects","zh":[{"label":"环境温度","value":"约 16–27℃","note":"堆肥蚯蚓，以垫料内部温度为准。"}],"en":[{"label":"Ambient temperature","value":"约 16–27℃","note":"Composting worms. Measure inside the bedding."}],"filter":{},"url":"https://sfyl.ifas.ufl.edu/sarasota/natural-resources/waste-reduction/composting/what-is-composting/meet-your-composting-team/worms-vermicomposting/"},
{"n":"蛇","slug":"reptiles","zh":[{"label":"环境温度","value":"分别测冷端、暖端和晒点表温，按物种核对昼夜温差"}],"en":[{"label":"Ambient temperature","value":"Check cool and warm ends, basking surface and the day/night gradient by species"}],"filter":{}},
{"n":"蛞蝓","slug":"mollusks","zh":[{"label":"环境温度","value":"记录躲藏处温度和湿度，并比较夜间活动时的变化"}],"en":[{"label":"Ambient temperature","value":"Compare shelter temperature and humidity with conditions during night activity"}],"filter":{}},
{"n":"蛤蜊","slug":"mollusks","zh":[{"label":"参考水温范围","value":"按种类与潮区核对，记录低潮时的温度变化"},{"label":"水域类型","value":"按种类核对海水或河口汽水（半咸水）"}],"en":[{"label":"Reference water-temperature range","value":"Check species and tidal zone, including low-tide changes"},{"label":"Water type","value":"Marine or estuarine brackish water by species"}],"filter":{}},
{"n":"蛾","slug":"insects","zh":[{"label":"环境温度","value":"记录寄主或停栖处气温、日照及发育阶段"}],"en":[{"label":"Ambient temperature","value":"Log air temperature and sun exposure at the host or perch, with life stage"}],"filter":{}},
{"n":"蜈蚣草","slug":"aquatic_plants","zh":[{"label":"参考水温范围","value":"20–24℃","note":"同名水草较多，限标签为 Egeria densa 的植株。"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"20–24℃","note":"Only for plants labelled Egeria densa. Common names vary."},{"label":"Water type","value":"Freshwater"}],"filter":{},"url":"https://www.flowgrow.de/db/aquaticplants/egeria-densa"},
{"n":"蜗牛","slug":"mollusks","zh":[{"label":"环境温度","value":"记录躲藏处温度和湿度，并比较夜间活动时的变化"}],"en":[{"label":"Ambient temperature","value":"Compare shelter temperature and humidity with conditions during night activity"}],"filter":{}},
{"n":"蜘蛛","slug":"arachnids","zh":[{"label":"环境温度","value":"确认种类和栖息层，测实际栖息处温度与湿度"}],"en":[{"label":"Ambient temperature","value":"Identify species and microhabitat. Measure local temperature and humidity"}],"filter":{}},
{"n":"蜜蜂","slug":"insects","zh":[{"label":"环境温度","value":"约 34℃","note":"蜂群育虫区温度，不能当作室外气温目标。"}],"en":[{"label":"Ambient temperature","value":"约 34℃","note":"Brood nest temperature, not an outdoor air target."}],"filter":{},"url":"https://ask.ifas.ufl.edu/publication/in1102"},
{"n":"蜥蜴","slug":"reptiles","zh":[{"label":"环境温度","value":"分别测冷端、暖端和晒点表温，按物种核对昼夜温差"}],"en":[{"label":"Ambient temperature","value":"Check cool and warm ends, basking surface and the day/night gradient by species"}],"filter":{}},
{"n":"蜻蜓","slug":"insects","zh":[{"label":"环境温度","value":"稚虫记录水温，成虫记录活动点气温"}],"en":[{"label":"Ambient temperature","value":"Record water for nymphs and air at the flight site for adults"}],"filter":{}},
{"n":"蝉","slug":"insects","zh":[{"label":"环境温度","value":"地下阶段测所在土层温度，地表活动时记录近地气温"}],"en":[{"label":"Ambient temperature","value":"Measure soil at occupied depth underground and near-ground air during surface activity"}],"filter":{}},
{"n":"蝗虫","slug":"insects","zh":[{"label":"环境温度","value":"记录寄主或停栖处气温、日照及发育阶段"}],"en":[{"label":"Ambient temperature","value":"Log air temperature and sun exposure at the host or perch, with life stage"}],"filter":{}},
{"n":"蝴蝶","slug":"insects","zh":[{"label":"环境温度","value":"记录寄主或停栖处气温、日照及发育阶段"}],"en":[{"label":"Ambient temperature","value":"Log air temperature and sun exposure at the host or perch, with life stage"}],"filter":{}},
{"n":"蝾螈","slug":"amphibians","zh":[{"label":"环境温度","value":"分开记录水生期水温与陆栖期躲藏处气温，按物种核对"}],"en":[{"label":"Ambient temperature","value":"Track aquatic water and terrestrial shelter temperatures separately by species and stage"}],"filter":{}},
{"n":"螃蟹","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"22–27℃","note":"仅限热带淡水观赏蟹，不能套用于河口或海生蟹。"},{"label":"水域类型","value":"按种类区分淡水、汽水（半咸水）或海水"}],"en":[{"label":"Reference water-temperature range","value":"22–27℃","note":"Tropical freshwater aquarium crabs only. Excludes estuarine and marine crabs."},{"label":"Water type","value":"Fresh, brackish or marine by species"}],"filter":{"water_types":["freshwater","brackish","marine"]},"url":"https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-invertebrates/how-to-look-after-crayfish-and-freshwater-crabs/"},
{"n":"螨","slug":"arachnids","zh":[{"label":"环境温度","value":"确认种类和栖息层，测实际栖息处温度与湿度"}],"en":[{"label":"Ambient temperature","value":"Identify species and microhabitat. Measure local temperature and humidity"}],"filter":{}},
{"n":"螯虾","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"22–27℃","note":"仅供热带观赏螯虾参考，冷水种另查。"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"22–27℃","note":"Tropical aquarium crayfish only. Check cold-water species separately."},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":22,"temperature_max_c":27},"url":"https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-tropical-freshwater-invertebrates/how-to-look-after-crayfish-and-freshwater-crabs/"},
{"n":"螳螂","slug":"insects","zh":[{"label":"环境温度","value":"记录寄主或停栖处气温、日照及发育阶段"}],"en":[{"label":"Ambient temperature","value":"Log air temperature and sun exposure at the host or perch, with life stage"}],"filter":{}},
{"n":"蟾蜍","slug":"amphibians","zh":[{"label":"环境温度","value":"分开记录水生期水温与陆栖期躲藏处气温，按物种核对"}],"en":[{"label":"Ambient temperature","value":"Track aquatic water and terrestrial shelter temperatures separately by species and stage"}],"filter":{}},
{"n":"角螺","slug":"mollusks","zh":[{"label":"参考水温范围","value":"22–27℃","note":"角螺（Clithon corona）成螺缸养参考"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"22–27℃","note":"Adult Clithon corona in an aquarium"},{"label":"Water type","value":"Freshwater"}],"filter":{},"url":"https://www.fishkeeper.co.uk/fish/freshwater/miscellaneous/bumblebee-horn-snail-"},
{"n":"金鱼","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"20–24℃","note":"缸养金鱼"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"20–24℃","note":"Aquarium goldfish"},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":20,"temperature_max_c":24},"url":"https://kb.rspca.org.au/categories/companion-animals/fish/how-should-i-care-for-my-goldfish"},
{"n":"金鱼藻","slug":"aquatic_plants","zh":[{"label":"水域类型","value":"淡水"}],"en":[{"label":"Water type","value":"Freshwater"}],"filter":{}},
{"n":"锦鲤","slug":"fish_crustaceans","zh":[{"label":"参考水温范围","value":"4–24℃","note":"室外池塘季节参考范围，低端不是生长目标。"},{"label":"水域类型","value":"淡水"}],"en":[{"label":"Reference water-temperature range","value":"4–24℃","note":"Seasonal pond range. The lower end is not a growth target."},{"label":"Water type","value":"Freshwater"}],"filter":{"temperature_min_c":4,"temperature_max_c":24},"url":"https://ornamentalfish.org/what-we-do/advice-information/care-sheets/caresheets-coldwater-fish/how-to-look-after-pond-fish/"},
{"n":"青蛙","slug":"amphibians","zh":[{"label":"环境温度","value":"分开记录水生期水温与陆栖期躲藏处气温，按物种核对"}],"en":[{"label":"Ambient temperature","value":"Track aquatic water and terrestrial shelter temperatures separately by species and stage"}],"filter":{}},
{"n":"面包虫","slug":"insects","zh":[{"label":"环境温度","value":"25–27℃","note":"黄粉虫饲养参考，在饲养盒内测量。"}],"en":[{"label":"Ambient temperature","value":"25–27℃","note":"Mealworm colony reference. Measure inside the rearing container."}],"filter":{},"url":"https://pmc.ncbi.nlm.nih.gov/articles/PMC7583277/"},
{"n":"马","slug":"backyard_animals","zh":[{"label":"环境温度","value":"结合冬毛、风雨和避风条件判断体感"}],"en":[{"label":"Ambient temperature","value":"Consider coat, wind, rain and shelter"}],"filter":{}},
{"n":"鸡","slug":"backyard_animals","zh":[{"label":"环境温度","value":"约 16–24℃","note":"成年鸡舒适区，雏鸡育雏另计。"}],"en":[{"label":"Ambient temperature","value":"约 16–24℃","note":"Comfort range for mature chickens, not brooder settings."}],"filter":{},"url":"https://extension.umn.edu/agriculture/animals-and-livestock/poultry/preventing-heat-stress-in-poultry"},
{"n":"鸭","slug":"backyard_animals","zh":[{"label":"环境温度","value":"约 30℃","note":"刚出壳的雏鸭育雏区，随日龄调整。"}],"en":[{"label":"Ambient temperature","value":"约 30℃","note":"Brooding area at hatch. Adjust as ducklings age."}],"filter":{},"url":"https://www.vet.cornell.edu/animal-health-diagnostic-center/programs/duck-research-laboratory/duck-housing-and-management"},
{"n":"鸽子","slug":"birds","zh":[{"label":"环境温度","value":"测栖架附近早晚气温，按鸟种、日龄和羽毛发育核对"}],"en":[{"label":"Ambient temperature","value":"Measure morning and evening air at perch height. Check species, age and feathering"}],"filter":{}},
{"n":"鹅","slug":"backyard_animals","zh":[{"label":"环境温度","value":"育雏时分别测雏鹅背高处暖区和避热区"}],"en":[{"label":"Ambient temperature","value":"Measure warm and cooler zones at gosling back height"}],"filter":{}},
{"n":"鹌鹑","slug":"backyard_animals","zh":[{"label":"环境温度","value":"约 32–35℃","note":"仅限出壳后第一周的育雏暖区。"}],"en":[{"label":"Ambient temperature","value":"约 32–35℃","note":"Warm brooder area during the first week only."}],"filter":{},"url":"https://extension.msstate.edu/agriculture/livestock/poultry/temperatures-recommended-for-brooding-quail"},
{"n":"鹦鹉","slug":"birds","zh":[{"label":"环境温度","value":"测栖架附近早晚气温，按鸟种、日龄和羽毛发育核对"}],"en":[{"label":"Ambient temperature","value":"Measure morning and evening air at perch height. Check species, age and feathering"}],"filter":{}},
{"n":"鹭","slug":"birds","zh":[{"label":"环境温度","value":"记录观察点的气温、日照和时段，区分成鸟与幼鸟"}],"en":[{"label":"Ambient temperature","value":"Log local air temperature, sun exposure and time. Distinguish adults from young"}],"filter":{}},
{"n":"麻雀","slug":"birds","zh":[{"label":"环境温度","value":"记录观察点的气温、日照和时段，区分成鸟与幼鸟"}],"en":[{"label":"Ambient temperature","value":"Log local air temperature, sun exposure and time. Distinguish adults from young"}],"filter":{}},
{"n":"黑水虻","slug":"insects","zh":[{"label":"环境温度","value":"23–30℃","note":"一至五龄幼虫文献参考，注意料层内部发热。"}],"en":[{"label":"Ambient temperature","value":"23–30℃","note":"Reported range for larval instars 1–5. Monitor heat inside the substrate."}],"filter":{},"url":"https://www.mdpi.com/2077-0472/14/1/8"},
{"n":"龟","slug":"reptiles","zh":[{"label":"环境温度","value":"水龟分别测水温和晒台表温，陆龟测冷暖区"}],"en":[{"label":"Ambient temperature","value":"Check water and basking surface for aquatic turtles, cool and warm zones for tortoises"}],"filter":{}}
]
$rows$::jsonb) as r(n text, slug text, zh jsonb, en jsonb, filter jsonb, url text)
  loop
    select g.id, jsonb_build_object('zh',g.content,'en',g.content_en)
      into strict target, overrides
      from public.guide_entries g join public.guide_sections s on s.id=g.section_id
     where g.category='insect_fish' and g.is_active and g.source='preset'
       and s.slug=item.slug and g.name=item.n;
    if target=any(seen) then raise exception 'Duplicate: %',item.n; end if;
    seen := array_append(seen,target);
    -- The cattle preset has a legacy public override replacing the entire
    -- member parameter array. Move those exact values to member storage in
    -- this transaction before removing only the redundant override key.
    if ((overrides->'zh') ? 'parameters' or (overrides->'en') ? 'parameters') and item.n <> '牛' then
      raise exception 'Unexpected public override: %',item.n;
    end if;
    foreach lang in array array['zh','en'] loop
      select case lang when 'zh' then content_zh else content_en end into strict doc
        from private.guide_member_content where guide_id=target for update;
      original := doc;
      params := doc->'parameters';
      if jsonb_typeof(params) is distinct from 'array' or
         jsonb_typeof(doc->'sources') is distinct from 'array' then
        raise exception 'Invalid content: % %',item.n,lang;
      end if;
      if item.n='牛' and (overrides->lang) ? 'parameters' then
        if jsonb_typeof(overrides->lang->'parameters') is distinct from 'array' or params <> '[]'::jsonb then
          raise exception 'Unexpected cattle parameter override shape: %',lang;
        end if;
        params := overrides->lang->'parameters';
      end if;
      for param in select value from jsonb_array_elements(case lang when 'zh' then item.zh else item.en end) loop
        prior := (select value from jsonb_array_elements(params) where value->>'label'=param->>'label');
        if prior is null then
          params := params || jsonb_build_array(param);
        elsif prior = param then
          continue;
        elsif item.slug='aquatic_plants' and prior->>'value' in ('水温待确认','Range unverified') then
          select jsonb_agg(case when value=prior then param else value end order by ord)
            into params from jsonb_array_elements(params) with ordinality as p(value,ord);
        else
          raise exception 'Conflicting parameter: % % %',item.n,lang,param->>'label';
        end if;
      end loop;
      doc := jsonb_set(doc,'{parameters}',params);
      if item.url is not null and not exists
         (select 1 from jsonb_array_elements(doc->'sources') where value->>'url'=item.url) then
        doc := jsonb_set(doc,'{sources}',(doc->'sources') || jsonb_build_array(jsonb_build_object(
          'title', (case lang when 'zh' then '温度参考 · ' else 'Temperature · ' end) || split_part(item.url,'/',3),
          'url', item.url)));
      end if;
      if doc is distinct from original then
        if lang='zh' then
          update private.guide_member_content set content_zh=doc where guide_id=target;
        else
          update private.guide_member_content set content_en=doc where guide_id=target;
        end if;
      end if;
    end loop;
    if item.n='牛' and ((overrides->'zh') ? 'parameters' or (overrides->'en') ? 'parameters') then
      update public.guide_entries set content=content-'parameters', content_en=content_en-'parameters'
       where id=target and content is not distinct from overrides->'zh' and content_en is not distinct from overrides->'en';
      if not found then raise exception 'Cattle override changed concurrently'; end if;
    end if;
    -- Only unambiguous detail labels imply a salinity filter. Mixed common
    -- names (e.g. crabs, native fish) must not imply every species fits every tank.
    if exists (select 1 from jsonb_array_elements(item.zh) where value->>'label'='水域类型' and value->>'value'='淡水') then
      item.filter := item.filter || '{"water_types":["freshwater"]}'::jsonb;
    elsif exists (select 1 from jsonb_array_elements(item.zh) where value->>'label'='水域类型' and value->>'value'='海水') then
      item.filter := item.filter || '{"water_types":["marine"]}'::jsonb;
    end if;
    if item.n='螃蟹' then item.filter := item.filter - 'water_types'; end if;
    -- Numeric ambient ranges are independently sourced; do not promote a
    -- brooder, nest, basking point or substrate measurement into an air range.
    if item.n='兔' then
      item.filter := item.filter || '{"ambient_temperature_min_c":10,"ambient_temperature_max_c":20}'::jsonb;
    elsif item.n='鸡' then
      item.filter := item.filter || '{"ambient_temperature_min_c":16,"ambient_temperature_max_c":24}'::jsonb;
    elsif item.n='面包虫' then
      item.filter := item.filter || '{"ambient_temperature_min_c":25,"ambient_temperature_max_c":27}'::jsonb;
    end if;
    if item.filter <> '{}'::jsonb then
      insert into private.guide_member_filters(guide_id, filters) values (target, '{}'::jsonb)
        on conflict (guide_id) do nothing;
      select filters into strict current_filters from private.guide_member_filters where guide_id=target for update;
      if jsonb_typeof(current_filters) is distinct from 'object' or exists (
        select 1 from jsonb_each(item.filter) where current_filters ? key
          and current_filters->key <> value and current_filters->key not in ('[]'::jsonb,'null'::jsonb)
      ) then raise exception 'Conflicting filters: %',item.n; end if;
      update private.guide_member_filters set filters=filters || item.filter
       where guide_id=target and not (filters @> item.filter);
    end if;
    processed := processed+1;
  end loop;
  if cardinality(seen) <> 74 or processed <> 74 then raise exception 'Unexpected guide count: %',processed; end if;
end
$ecology$;
