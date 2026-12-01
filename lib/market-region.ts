import { Converter } from "opencc-js/t2cn";
import { pinyin } from "pinyin-pro";
import { getLocalizedCountryOptions, getRegionOptions } from "@/lib/region-shared";

export type MarketRegionFields = {
  country_name?: string | null;
  region_name?: string | null;
  city_name?: string | null;
};
type PublishedMarketRegion = MarketRegionFields & { location_text?: string | null };

const simplify = Converter({ from: "tw", to: "cn" });
const han = /\p{Script=Han}/u;
const allHan = /^\p{Script=Han}+$/u;

function normalize(value: string) {
  return simplify(value.normalize("NFKC").trim())
    .toLocaleLowerCase("en")
    .normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[\s'’·.\-]+/gu, "");
}
function coarsePart(value?: string | null): string {
  const text = value?.trim() || "";
  // Do not turn an old street address, phone number or GPS into a public city.
  if (!text || text.length > 80 || !/^[\p{L}\p{M}\s.'’()\-]+$/u.test(text)) return "";
  if (/(?:路|街道|街|弄|巷|门牌|門牌|号|號|室|幢|楼|樓|小区|小區|村)$/u.test(text) ||
      /\b(?:street|avenue|road|lane|apartment|suite|building)\b/i.test(text)) return "";
  return text;
}

// Aliases are scoped to geography. They must never be evaluated on titles,
// descriptions, usernames, categories or the user-entered meeting place.
const aliasGroups = [
  ["中国", "China", "PRC", "中华人民共和国"],
  ["美国", "United States", "USA", "US", "United States of America"],
  ["英国", "United Kingdom", "UK", "Great Britain"],
  ["韩国", "South Korea", "Republic of Korea", "Korea"],
  ["日本", "Japan", "Nippon"],
  ["新加坡", "Singapore"],
  ["宁波", "Ningbo"], ["杭州", "Hangzhou"], ["上海", "Shanghai"],
  ["北京", "Beijing", "Peking"], ["天津", "Tianjin"],
  ["广州", "Guangzhou", "Canton"], ["深圳", "Shenzhen"],
  ["重庆", "Chongqing"], ["成都", "Chengdu"], ["西安", "Xi'an"],
  ["厦门", "Xiamen", "Amoy"], ["六安", "Lu'an"],
  ["乐清", "Yueqing"], ["台州", "Taizhou"], ["蚌埠", "Bengbu"],
  ["长沙", "Changsha"], ["沈阳", "Shenyang"],
  ["东京", "東京", "Tokyo"], ["大阪", "Osaka"], ["京都", "Kyoto"],
  ["纽约", "New York", "NYC"], ["伦敦", "London"], ["巴黎", "Paris"],
  ["悉尼", "Sydney"], ["墨尔本", "Melbourne"], ["首尔", "Seoul"],
  ["香港", "Hong Kong"], ["澳门", "Macao", "Macau"],
  ["浙江", "浙", "Zhejiang"], ["江苏", "苏", "Jiangsu"],
  ["广东", "粤", "Guangdong"], ["福建", "闽", "Fujian"],
  ["山东", "鲁", "Shandong"], ["四川", "川", "蜀", "Sichuan"],
  ["湖南", "湘", "Hunan"], ["湖北", "鄂", "Hubei"],
  ["河南", "豫", "Henan"], ["江西", "赣", "Jiangxi"],
  ["安徽", "皖", "Anhui"], ["重庆", "渝"], ["上海", "沪"],
  ["北京", "京"], ["天津", "津"],
];
const placeReadings: Record<string, string> = {
  "六安": "luan", "乐清": "yueqing", "重庆": "chongqing",
  "厦门": "xiamen", "蚌埠": "bengbu", "长沙": "changsha",
  "长安": "changan", "长春": "changchun", "长治": "changzhi",
  "单县": "shanxian", "朝阳": "chaoyang", "铅山": "yanshan",
  "丽水": "lishui", "台州": "taizhou", "亳州": "bozhou",
};
const stripSuffix = (value: string) =>
  value.replace(/(?:特别行政区|自治区|自治州|自治县|省|市|县|区)$/u, "");
function baseName(value: string) {
  return stripSuffix(normalize(value));
}
const commonCountries = getLocalizedCountryOptions("zh").filter(x => x.code !== "OTHER");
const englishCountries = getLocalizedCountryOptions("en").filter(x => x.code !== "OTHER");
const countryAliases: string[][] = commonCountries.map(x => [
  x.name, englishCountries.find(en => en.code === x.code)?.name || "", x.code,
]);
let internationalCountryAliases: string[][] | null = null;
function allCountryAliases() {
  if (internationalCountryAliases) return internationalCountryAliases;
  const result = [...countryAliases];
  // Intl's installed CLDR data supplies names in both UI languages; this
  // does not restrict the user's free input to a fixed region dropdown.
  try {
    const zh = new Intl.DisplayNames(["zh-Hans"], { type: "region", fallback: "none" });
    const en = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      const names = [zh.of(code), en.of(code)].filter((x): x is string => Boolean(x && x !== code));
      if (names.length === 2) result.push([...names, code]);
    }
  } catch { /* Older WebViews still have the bundled country aliases. */ }
  internationalCountryAliases = result;
  return result;
}
function countryMatch(value: string) {
  const target = normalize(value);
  return allCountryAliases().some(group => group.some(x => normalize(x) === target));
}
const cnRegions = getRegionOptions("CN").map(x => baseName(x.value));
const isChineseRegion = (value: string) => cnRegions.includes(baseName(value));

function isCityLike(value: string, profile?: MarketRegionFields | null) {
  const name = baseName(value);
  return Boolean(name && (
    /市$/u.test(simplify(value)) ||
    (profile?.city_name && name === baseName(profile.city_name)) ||
    aliasGroups.some(group => group.some(x => baseName(x) === name) &&
      !countryMatch(value) && !isChineseRegion(value))
  ));
}

/** Read structured publication fields first. Legacy location_text is read only
 * as a delimited coarse region snapshot, never searched as arbitrary text. */
function legacyRegion(value?: string | null, profile?: MarketRegionFields | null): MarketRegionFields {
  const parts = (value || "").split(/\s*(?:·|•|,|，|\/|｜|\|)\s*/u).map(x => x.trim()).filter(Boolean);
  if (!parts.length || parts.length > 4) return {};
  if (countryMatch(parts[0])) {
    return {
      country_name: coarsePart(parts[0]),
      region_name: coarsePart(parts[1]),
      city_name: coarsePart(parts[2]) || (parts.length === 2 && isCityLike(parts[1], profile) ? coarsePart(parts[1]) : ""),
    };
  }
  if (isChineseRegion(parts[0]) && parts.length > 1) {
    return { country_name: "中国", region_name: coarsePart(parts[0]), city_name: coarsePart(parts[1]) };
  }
  if (parts.length === 1 && isCityLike(parts[0], profile)) {
    return { city_name: coarsePart(parts[0]) };
  }
  return {};
}

export function getMarketRegion(item: PublishedMarketRegion, profile?: MarketRegionFields | null): MarketRegionFields {
  const posted = {
    country_name: coarsePart(item.country_name),
    region_name: coarsePart(item.region_name),
    city_name: coarsePart(item.city_name),
  };
  if (posted.city_name) return posted;
  const legacy = legacyRegion(item.location_text, profile);
  if (legacy.city_name) return {
    country_name: posted.country_name || legacy.country_name || "",
    region_name: posted.region_name || legacy.region_name || "",
    city_name: legacy.city_name,
  };
  // The same effective fields feed the city shown on the card and the filter.
  // Never use profile.location (legacy free-text address) or transaction_place.
  return {
    country_name: posted.country_name || legacy.country_name || coarsePart(profile?.country_name),
    region_name: posted.region_name || legacy.region_name || coarsePart(profile?.region_name),
    city_name: coarsePart(profile?.city_name),
  };
}
export function getMarketCity(item: PublishedMarketRegion, profile?: MarketRegionFields | null) {
  return getMarketRegion(item, profile).city_name || "";
}
export function marketRegionSnapshot(profile?: MarketRegionFields | null) {
  return {
    country_name: coarsePart(profile?.country_name) || null,
    region_name: coarsePart(profile?.region_name) || null,
    city_name: coarsePart(profile?.city_name) || null,
  };
}

function readings(value: string) {
  const normalized = normalize(value);
  const name = stripSuffix(normalized);
  const reading = placeReadings[name] || normalize(pinyin(name, { toneType: "none" }));
  return { name, reading };
}
function matchPart(part: string, keyword: string, isCountry: boolean) {
  const target = normalize(part);
  if (!target) return 0;
  if (target === keyword || baseName(part) === keyword) return 4;
  // Restrict one-character/one-letter fuzzy matches; exact aliases still work.
  if (keyword.length >= 2 && target.includes(keyword)) return 3;
  const groups = isCountry ? [...aliasGroups, ...allCountryAliases()] : aliasGroups;
  const related = groups.filter(group => group.some(x => baseName(x) === baseName(part))).flat();
  if (related.some(x => {
    const alias = normalize(x);
    return alias === keyword || (keyword.length >= 3 && alias.includes(keyword));
  })) return 2;
  const { name, reading } = readings(part);
  if (!han.test(name) || !reading) return 0;
  if (/^[a-z]{3,}$/u.test(keyword) && (reading === keyword || (keyword.length >= 4 && reading.startsWith(keyword)))) return 1;
  // Homophone tolerance is intentionally exact at the whole place-name level.
  // Do not match one character or expand to all similar spellings.
  if (allHan.test(keyword) && keyword.length >= 2) {
    const inputReading = readings(keyword).reading;
    if (inputReading && inputReading === reading) return 1;
  }
  return 0;
}

/** 4 exact, 3 partial, 2 aliases, 1 pinyin/homophones, 0 no match. */
export function scoreMarketRegion(item: PublishedMarketRegion, profile: MarketRegionFields | null | undefined, input: string) {
  const keyword = normalize(input);
  if (!keyword) return 4;
  const region = getMarketRegion(item, profile);
  return Math.max(
    matchPart(region.country_name || "", keyword, true),
    matchPart(region.region_name || "", keyword, false),
    matchPart(region.city_name || "", keyword, false),
  );
}
