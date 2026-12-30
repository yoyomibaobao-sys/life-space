"use client";

import { useShellPageOptions } from "@/components/navigation/ShellPageOptions";

import { useContext, useState, type CSSProperties } from "react";
import { useWeb } from "@/components/ui/WebCards";
import { AppCardContext, appCardDate } from "@/components/ui/AppCardContext";
import InternalLink from "@/components/navigation/InternalLink";
import MarketOwnerActions from "@/components/market/MarketOwnerActions";
import { MarketFavoriteButton, type Favorite } from "./MarketFavorite";
import type { MarketPostDisplayRow, MarketProfileBrief } from "@/lib/market-feed";
import { formatMarketTime, getMarketCardTime, getMarketItemCategoryLabel, getMarketPostTypeLabel, getMarketPrice, formatMarketTransactionMethods } from "@/lib/market-types";
import { getMediaStoragePathFromUrl } from "@/lib/media-urls";
import { getMarketCity } from "@/lib/market-region";
import { useLanguage } from "@/lib/i18n/useLanguage";

type Props = {
  item: MarketPostDisplayRow;
  profile?: MarketProfileBrief | null;
  compact?: boolean;
  eager?: boolean;
  currentUserId?: string | null;
  online?: boolean;
  onChanged?: () => void | Promise<void>;
  showStatus?: boolean;
  favorites?: Map<string, Favorite>;
  favoritesOnly?: boolean;
};

export default function MobileMarketFeedCard({ item, profile, eager, compact, currentUserId, online, onChanged, showStatus, favorites, favoritesOnly }: Props) {
  const { language, t } = useLanguage();
  const { rememberMarketTitle } = useShellPageOptions();
  const app = useContext(AppCardContext);
  const web = useWeb();
  const desktopWeb = web && !compact && !app;
  const cardTime = formatMarketTime(getMarketCardTime(item));
  const price = getMarketPrice(item);
  const city = getMarketCity(item, profile);
  const method = formatMarketTransactionMethods(item.transaction_methods, language);
  const cover = item.display_cover_thumb_url || item.display_cover_image_url;
  const own = currentUserId === item.user_id;
  return (
    <article style={favoritesOnly && item.status === "ended" ? {...mobileMarketCardStyle,opacity:0.7,filter:"grayscale(1)"} : mobileMarketCardStyle}>
      <InternalLink href={`/market/${item.id}`} onClick={rememberMarketTitle ? () => rememberMarketTitle(item.id, item.title) : undefined} aria-label={`${t.market.view}：${item.title}`}
        style={{ position: "absolute", inset: 0, zIndex: 1, borderRadius: 14 }} />
      {app && cover ? <MarketCover key={item.id} src={cover} eager={eager}
        path={getMediaStoragePathFromUrl(cover) ||
          (cover !== item.display_cover_image_url ? item.cover_thumb_path : item.cover_image_path)}
        fallback={t.market.name} /> : app && item.coverPending ?
        <div style={imageStyle} /> : cover ? <img src={cover} alt="" style={imageStyle} loading={eager ? "eager" : "lazy"} decoding="async" fetchPriority={eager ? "high" : "auto"} /> :
        <div style={fallbackStyle}>{t.market.name}</div>}
      <div data-app-market-copy={app || undefined} style={app ? { ...contentStyle, justifyContent: "space-between", gap: 1 } : contentStyle}>
        <div style={app ? { ...headerStyle, flexWrap: "nowrap" } : headerStyle}>
          <span style={typeStyle}>{getMarketPostTypeLabel(item.post_type, language)}</span>
          <span style={categoryStyle}>{getMarketItemCategoryLabel(item.item_category, language)}</span>
          {!app && !compact && price ? <span style={priceStyle} title={price}>{price}</span> : null}
          <span style={timeStyle}>{app || web ? appCardDate(cardTime) : cardTime}</span>
        </div>
        {app && (price || method) ? (
          <div style={appPriceMethodStyle}>
            {price ? <span style={{ ...priceStyle, flex: "0 1 auto", maxWidth: method ? "65%" : "100%" }} title={price}>{price}</span> : null}
            {method ? <span style={{ ...methodStyle, flex: "1 1 auto" }} title={method}>{method}</span> : null}
          </div>
        ) : !app && compact && price ? <div style={priceStyle} title={price}>{price}</div> : null}
        <h2 style={desktopWeb ? webTitleStyle : titleStyle}>{item.title}</h2>
        {item.description ? <p style={descriptionStyle}>{item.description}</p> : null}
        {!app && method ? <div style={methodStyle}>{method}</div> : null}
        <div style={app ? { ...metaStyle, marginTop: 0, height: 26 } : metaStyle}>
          {city ? <span style={ellipsis}>{city}</span> : null}
          {city && profile?.username ? <span aria-hidden="true">·</span> : null}
          {profile?.username ? <InternalLink href={own ? "/archive" : `/user/${item.user_id}`}
            style={{ ...ellipsis, color: "#4f7b45", position: "relative", zIndex: 2, textDecoration: "none" }}>{profile.username}</InternalLink> : null}
          {showStatus ? <span style={{ whiteSpace: "nowrap", color: item.status === "ended" ? "#888" : "#4f7b45" }}>{item.status === "ended" ? t.market.ended : t.market.active}</span> : null}
          <div style={{ flex: 1 }} />
          {currentUserId && !own && favorites && online && (
            <MarketFavoriteButton userId={currentUserId} postId={item.id}
              saved={favorites.get(item.id)} confirmRemove={favoritesOnly} />
          )}
          <MarketOwnerActions app={app} item={item} currentUserId={currentUserId} online={online} onChanged={onChanged} />
        </div>
      </div>
    </article>
  );
}

// A refreshed signed URL must not blank an already painted listing.
function MarketCover({src, path, eager, fallback}: {
  src: string; path?: string | null; eager?: boolean; fallback: string;
}) {
  const identity = path || src;
  const [shown, setShown] = useState<{src: string; identity: string} | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Keep the first in-flight request too. Renew its URL only if that request fails.
  const [initial] = useState({src, identity});
  const preferred = shown ?? initial;
  const current = preferred.identity === identity && preferred.src !== failed ? preferred.src : src;
  const sources = shown && shown.src !== current ? [shown.src, current] : [current];
  return <div style={{...imageStyle, position: "relative", overflow: "hidden"}}>
    {!shown && failed === current && <div style={fallbackStyle}>{fallback}</div>}
    {sources.map(url => <img key={url} src={url} alt="" width={side} height={side}
      style={{...imageStyle, position: "absolute", inset: 0, opacity: shown ? Number(shown.src === url) : Number(failed !== url)}}
      loading={eager ? "eager" : "lazy"} decoding="async" fetchPriority={eager ? "high" : "auto"}
      onLoad={() => { if (url === current) { setShown({src: url, identity}); setFailed(null); } }}
      onError={() => setFailed(url)} />)}
  </div>;
}

const side = 112;
const ellipsis: CSSProperties = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
export const mobileMarketCardStyle: CSSProperties = {
  position: "relative", display: "grid", gridTemplateColumns: `${side}px minmax(0, 1fr)`, gap: 8,
  color: "inherit", background: "#fff", border: "1px solid #e4ece0", borderRadius: 14, padding: 7,
  alignItems: "start", boxShadow: "0 8px 20px rgba(32,56,24,0.04)", minWidth: 0,
};
export const mobileMarketListStyle: CSSProperties = {
  display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 7,
};
const imageStyle: CSSProperties = { width: side, height: side, objectFit: "cover", borderRadius: 12, background: "#f0f4ed", boxSizing: "border-box" };
const fallbackStyle: CSSProperties = { ...imageStyle, color: "#6f7b69", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700 };
const contentStyle: CSSProperties = { minWidth: 0, minHeight: side, display: "flex", flexDirection: "column", gap: 2 };
const headerStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 3, flexShrink: 0, minWidth: 0, minHeight: 18, flexWrap: "wrap" };
const typeStyle: CSSProperties = { ...ellipsis, flexShrink: 0, borderRadius: 999, background: "#edf4e8", color: "#4f7b45", padding: "1px 4px", fontSize: 10, fontWeight: 700 };
const categoryStyle: CSSProperties = { ...typeStyle, flexShrink: 0, background: "#f5f3e8", color: "#7a6b35" };
const priceStyle: CSSProperties = { ...ellipsis, color: "#a65d37", fontSize: 12, fontWeight: 700, lineHeight: "15px", flexShrink: 0, maxWidth: "100%" };
const appPriceMethodStyle: CSSProperties = { display: "flex", alignItems: "baseline", gap: 6, minWidth: 0, flexShrink: 0 };
const timeStyle: CSSProperties = { marginLeft: "auto", flexShrink: 0, whiteSpace: "nowrap", color: "#8a9585", fontSize: 11 };
const titleStyle: CSSProperties = { ...ellipsis, margin: 0, color: "#1f2a1f", fontSize: 15, lineHeight: "19px", fontWeight: 700, flexShrink: 0 };
const descriptionStyle: CSSProperties = { margin: 0, color: "#5f6a5b", fontSize: 12, lineHeight: "15px", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", minHeight: 0, maxHeight: 30, flex: "0 1 auto", overflowWrap: "anywhere" };
// Match the website owner-project title (15px / 650) and summary (12px).
const webTitleStyle: CSSProperties = { ...titleStyle, fontSize: 15, fontWeight: 650 };
const methodStyle: CSSProperties = { ...ellipsis, color: "#778173", fontSize: 11, lineHeight: "13px", flexShrink: 0 };
const metaStyle: CSSProperties = { minWidth: 0, display: "flex", alignItems: "center", gap: 4, marginTop: "auto", color: "#778173", fontSize: 11, lineHeight: "17px", flexShrink: 0, height: 20 };
