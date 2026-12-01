import { formatCardDate } from "@/lib/date-time";
import type { Language } from "@/lib/i18n";

export type MarketPostType = "offer" | "exchange" | "gift" | "wanted";

export type MarketItemCategory =
  | "seed"
  | "seedling"
  | "cutting"
  | "potted"
  | "fruit"
  | "aquatic_plant"
  | "fish_shrimp"
  | "insect"
  | "tool_facility"
  | "other";

export type MarketPostStatus = "active" | "ended";

export type MarketPostRow = {
  id: string;
  user_id: string;
  archive_id: string | null;
  source_record_id: string | null;
  title: string;
  description: string | null;
  post_type: MarketPostType;
  item_category: MarketItemCategory;
  location_text: string | null; // Legacy published region; never use for new transaction-place text.
  country_name?: string | null;
  region_name?: string | null;
  city_name?: string | null;
  price_text?: string | null;
  transaction_methods?: MarketTransactionMethod[] | null;
  transaction_place?: string | null;
  external_url?: string | null;
  external_label?: string | null;
  cover_image_url: string | null;
  cover_image_path: string | null;
  cover_thumb_url?: string | null;
  cover_thumb_path?: string | null;
  cover_upload_reservation_id?: string | null;
  status: MarketPostStatus;
  view_count: number | null;
  created_at: string;
  /** Server-set on publish and re-publish; legacy records may be null. */
  published_at?: string | null;
  updated_at: string | null;
  ended_at: string | null;
};

export const MARKET_POST_TYPE_OPTIONS: {
  value: MarketPostType;
  label: string;
}[] = [
  { value: "offer", label: "出售" },
  { value: "gift", label: "赠送" },
  { value: "wanted", label: "求购" },
  { value: "exchange", label: "交换" },
];

export const MARKET_ITEM_CATEGORY_OPTIONS: {
  value: MarketItemCategory;
  label: string;
}[] = [
  { value: "seed", label: "种子" },
  { value: "seedling", label: "苗" },
  { value: "cutting", label: "枝条" },
  { value: "potted", label: "盆栽" },
  { value: "fruit", label: "果实" },
  { value: "aquatic_plant", label: "水草" },
  { value: "fish_shrimp", label: "鱼虾" },
  { value: "insect", label: "昆虫" },
  { value: "tool_facility", label: "工具 / 设施" },
  { value: "other", label: "其他" },
];

export function getMarketPostTypeOptions(language: Language = "zh") {
  if (language !== "en") return MARKET_POST_TYPE_OPTIONS;
  return [
    { value: "offer" as const, label: "For sale" },
    { value: "gift" as const, label: "Give away" },
    { value: "wanted" as const, label: "Wanted" },
    { value: "exchange" as const, label: "Exchange" },
  ];
}

export function getMarketItemCategoryOptions(language: Language = "zh") {
  if (language !== "en") return MARKET_ITEM_CATEGORY_OPTIONS;
  return [
    { value: "seed" as const, label: "Seeds" },
    { value: "seedling" as const, label: "Seedlings" },
    { value: "cutting" as const, label: "Cuttings" },
    { value: "potted" as const, label: "Potted plants" },
    { value: "fruit" as const, label: "Fruit & produce" },
    { value: "aquatic_plant" as const, label: "Aquatic plants" },
    { value: "fish_shrimp" as const, label: "Fish & shrimp" },
    { value: "insect" as const, label: "Insects" },
    { value: "tool_facility" as const, label: "Tools / facilities" },
    { value: "other" as const, label: "Other" },
  ];
}

export function getMarketPostTypeLabel(
  value?: string | null,
  language: Language = "zh"
) {
  return (
    getMarketPostTypeOptions(language).find((item) => item.value === value)?.label ||
    (language === "en" ? "Market" : "集市")
  );
}

export function getMarketItemCategoryLabel(
  value?: string | null,
  language: Language = "zh"
) {
  return (
    getMarketItemCategoryOptions(language).find((item) => item.value === value)?.label ||
    (language === "en" ? "Other" : "其他")
  );
}

export type MarketTransactionMethod = "pickup" | "courier" | "delivery_to_place";

export function getMarketTransactionMethodOptions(language: Language = "zh") {
  return [
    { value: "pickup" as const, label: language === "zh" ? "自提" : "Pickup" },
    { value: "courier" as const, label: language === "zh" ? "快递" : "Courier" },
    { value: "delivery_to_place" as const, label: language === "zh" ? "送到指定地点" : "Delivery to specified place" },
  ];
}
export function marketTypeHasPrice(type: string | null | undefined) {
  return type === "offer" || type === "wanted";
}
export function getMarketPrice(item: Pick<MarketPostRow, "post_type" | "price_text">) {
  return marketTypeHasPrice(item.post_type) ? item.price_text?.trim() || "" : "";
}
export function normalizeMarketTransactionMethods(value: unknown): MarketTransactionMethod[] {
  if (!Array.isArray(value)) return [];
  return getMarketTransactionMethodOptions().map(x => x.value).filter(x => value.includes(x));
}
export function formatMarketTransactionMethods(value: unknown, language: Language = "zh") {
  const selected = normalizeMarketTransactionMethods(value);
  return getMarketTransactionMethodOptions(language).filter(x => selected.includes(x.value)).map(x => x.label).join(language === "zh" ? "、" : ", ");
}
export function marketListingFields(type: MarketPostType, price: string, methods: MarketTransactionMethod[], place: string) {
  return {
    price_text: marketTypeHasPrice(type) ? price.trim() || null : null,
    transaction_methods: normalizeMarketTransactionMethods(methods),
    transaction_place: place.trim() || null,
  };
}
export function isValidMarketPostType(value: unknown): value is MarketPostType {
  return MARKET_POST_TYPE_OPTIONS.some(item => item.value === value);
}
export function isValidMarketItemCategory(value: unknown): value is MarketItemCategory {
  return MARKET_ITEM_CATEGORY_OPTIONS.some(item => item.value === value);
}
export function getMarketUpdatedTime(item: Pick<MarketPostRow, "updated_at" | "published_at" | "created_at">) {
  const published = item.published_at || item.created_at;
  return item.updated_at && new Date(item.updated_at).getTime() > new Date(published).getTime() ? item.updated_at : null;
}
export function getMarketCardTime(item: Pick<MarketPostRow, "updated_at" | "published_at" | "created_at">) {
  return getMarketUpdatedTime(item) || item.published_at || item.created_at;
}

export function formatMarketTime(value?: string | null) {
  return formatCardDate(value);
}
