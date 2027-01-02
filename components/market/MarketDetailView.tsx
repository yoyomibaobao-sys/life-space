"use client";

import { supabase } from "@/lib/supabase";
import { useShellPageOptions } from "@/components/navigation/ShellPageOptions";

import { useEffect, useState, type CSSProperties } from "react";
import styles from "./MarketDetailView.module.css";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import InternalLink from "@/components/navigation/InternalLink";
import MarketShareButton from "@/components/market/MarketShareControl";
import { MarketFavoriteButton, useMarketFavorites } from "./MarketFavorite";
import MarketCommentsSection from "@/components/market/MarketCommentsSection";
import ArchiveLightbox from "@/components/archive-detail/ArchiveLightbox";
import UiIcon from "@/components/ui/UiIcon";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { formatPreciseDateTime } from "@/lib/date-time";
import { getMarketItemCategoryLabel, getMarketPostTypeLabel, getMarketPrice, getMarketUpdatedTime, formatMarketTransactionMethods } from "@/lib/market-types";
import { extractExternalHttpUrl } from "@/lib/external-url";
import type { LightboxImage } from "@/lib/archive-detail-types";
import type { MarketDetailPayload, MarketPostDisplayRow, MarketDetailMediaRow as MarketMediaRow } from "@/lib/market-detail-loader";

export default function MarketDetailView({ payload, loading, working, online, onBack, onStatus, onDelete, onExternalLink, android = false, onRetry }: {
  onRetry?: () => void;
  payload: MarketDetailPayload | null;
  loading: boolean;
  working: boolean;
  online: boolean;
  onBack: () => void;
  onStatus: (status: "active" | "ended") => void;
  onDelete: () => void;
  android?: boolean;
  onExternalLink?: (url: string) => void;
}) {
  const { language, t } = useLanguage();
  const item = payload?.item || null;
  const profile = payload?.profile || null;
  const archive = payload?.archive || null;
  const sourceRecord = payload?.sourceRecord || null;
  const marketMedia = payload?.marketMedia || [];
  const currentUserId = payload?.currentUserId || null;
  const isOwner = Boolean(currentUserId && item?.user_id === currentUserId);
  const {rows: marks} = useMarketFavorites(isOwner || !item ? null : currentUserId, online, item?.id);
  const favorite = currentUserId && !isOwner && item && marks && (item.status === "active" || marks.length > 0)
    ? <MarketFavoriteButton key={item.id} userId={currentUserId} postId={item.id} saved={marks[0]} label />
    : null;
  const postId = item?.id;
  const [total, setTotal] = useState<{id:string; count:number} | null>(null);
  useEffect(() => {
    if (!online || !postId) return;
    let version = 0;
    async function refresh(id: string) {
      const current = ++version;
      const { data, error } = await supabase.from("market_favorite_counts")
        .select("favorite_count").eq("post_id", id).maybeSingle();
      if (current === version) setTotal(!error && data ? {id, count:Number(data.favorite_count)} : null);
    }
    const update = () => { void refresh(postId); };
    update();
    window.addEventListener("market-favorites-changed", update);
    return () => { version++; window.removeEventListener("market-favorites-changed", update); };
  }, [online, postId, currentUserId]);
  const savedCount = total && total.id === postId
    ? <span>{language === "zh" ? "收藏" : "Saves"} {total.count}</span> : null;
  const [lightboxImages, setLightboxImages] = useState<LightboxImage[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  useEffect(() => {
    function updateViewportMode() { setIsMobileViewport(window.innerWidth < 760); }
    updateViewportMode();
    window.addEventListener("resize", updateViewportMode);
    return () => window.removeEventListener("resize", updateViewportMode);
  }, []);
  const isLightboxOpen = lightboxImages.length > 0;
  const coverImageUrl = item?.display_cover_image_url || null;
  const coverThumbUrl = item?.display_cover_thumb_url || coverImageUrl;
  const additionalMarketMedia = marketMedia.filter((media) => Boolean(media.display_url) && media.display_url !== coverImageUrl);
  useEffect(() => {
    if (!isLightboxOpen) return;
    const overflow = document.body.style.overflow;
    const touchAction = document.body.style.touchAction;
    document.body.style.overflow = "hidden";
    document.body.style.touchAction = "none";
    return () => { document.body.style.overflow = overflow; document.body.style.touchAction = touchAction; };
  }, [isLightboxOpen]);

  function openMarketLightbox(targetUrl: string) {
    if (!item) return;

    const images = buildMarketLightboxImages(
      item,
      marketMedia,
      t.market.market_image,
      t.market.market_cover
    );
    const nextIndex = images.findIndex((image) => image.url === targetUrl);

    if (!images.length || nextIndex < 0) return;

    setLightboxImages(images);
    setLightboxIndex(nextIndex);
  }

  const { detailPreview } = useShellPageOptions();
  const header = android ? <MobilePageHeaderView wrapTitle title={<span data-market-title>{item?.title || detailPreview?.title || t.market.detail_title}</span>}
    titleText={item?.title || detailPreview?.title || t.market.detail_title} onBack={onBack} ariaLabel={t.nav.back}
    right={item && <MarketShareButton item={item} disabled={!online} />} /> : null;

  const retry = onRetry && <button type="button" style={backLinkStyle} onClick={onRetry}>{language === "zh" ? "重新加载" : "Reload"}</button>;
  if (loading) {
    return <main data-market-detail-view="true" style={pageStyle}>{header}{android ? <section aria-busy="true" className="app-detail-frame" aria-label={t.market.loading} /> : t.market.loading}</main>;
  }

  if (!item) {
    return (
      <main data-market-detail-view="true" style={pageStyle}>
        {header}<div style={shellStyle}>
          <button type="button" onClick={onBack} className="mobile-app-desktop-only" style={backLinkStyle}>
            <UiIcon name="arrow-left" size={15} /> {t.market.back_to_market}
          </button>
          {(online || !android) && <section style={emptyStyle}>{retry || (online ? t.market.not_found : (language === "zh" ? "当前未联网，联网后查看集市详情" : "Offline. Connect to view this listing."))}</section>}
        </div>
      </main>
    );
  }

  const archiveName = archive?.title || "";
  const systemName = archive?.system_name || archive?.species_name_snapshot || "";
  const sourceArchiveId = sourceRecord?.archive_id || item.archive_id || "";
  const hasSource = Boolean(archive || sourceRecord);
  const price = getMarketPrice(item);
  const updated = getMarketUpdatedTime(item);
  const method = formatMarketTransactionMethods(item.transaction_methods, language);
  const place = item.transaction_place?.trim();
  const transaction = method || place ? (
              <section style={summaryInlineStyle}>
                {method ? <span style={summaryInlineItemStyle}><span style={summaryLabelStyle}>{t.market.transaction_method}</span><span style={summaryValueStyle}>{method}</span></span> : null}
                {place ? <span style={summaryInlineItemStyle}><span style={summaryLabelStyle}>{t.market.transaction_place}</span><span style={{ ...summaryValueStyle, overflowWrap: "anywhere" }}>{place}</span></span> : null}
              </section>
            ) : null;
  const compactDate = (value: string | null, withTime: boolean) => {
    const full = formatPreciseDateTime(value);
    const date = withTime ? full : full.split(" ")[0];
    return date.startsWith(new Date().getFullYear()+"/") ? date.slice(5) : date;
  };
  const externalUrl = extractExternalHttpUrl(item.external_url || "");

  return (
    <>
      {header}
      {retry}
      <main data-market-detail-view="true" style={android ? { ...pageStyle, paddingTop: 6 } : pageStyle}>
        <div style={shellStyle} className={!android ? styles.webShell : undefined}>
          <button type="button" onClick={onBack} className="mobile-app-desktop-only" style={backLinkStyle}>
            <UiIcon name="arrow-left" size={15} /> {t.market.back_to_market}
          </button>

          <section style={android ? { ...panelStyle, paddingTop: 8 } : panelStyle} className={!android && (coverImageUrl || additionalMarketMedia.length) ? `market-listing-wide ${styles.webWidePanel}` : undefined}>
            <div className="listing-heading" style={android ? {display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:6,marginBottom:8,minWidth:0} : {display:"contents"}}>
            {android ? <>
                <InternalLink href={isOwner ? "/archive" : `/user/${item.user_id}`} style={{...publisherLinkStyle,overflow:"hidden",whiteSpace:"nowrap",textOverflow:"ellipsis"}}>{profile?.username || t.market.unset_username}</InternalLink>
              <div data-market-stats style={{display:"flex",alignItems:"center",gap:"4px 9px",flexWrap:"wrap",fontSize:13,lineHeight:1.4,color:"#677565"}}>
                <span>{language === "zh" ? "发布" : "Posted"} {compactDate(item.published_at || item.created_at,false)}</span>
                {updated && <span>{language === "zh" ? "更新" : "Updated"} {compactDate(updated,false)}</span>}
                <span>{language === "zh" ? "浏览" : "Views"} {item.view_count ?? 0}</span>
                <span style={{minWidth:"4.5em",fontVariantNumeric:"tabular-nums"}}>{savedCount}</span>
                {favorite && <span style={{marginInlineStart:"auto"}}>{favorite}</span>}
              </div>
              <div data-market-badges style={badgeRowStyle}>
                <span style={typeBadgeStyle}>{getMarketPostTypeLabel(item.post_type,language)}</span>
                <span style={categoryBadgeStyle}>{getMarketItemCategoryLabel(item.item_category,language)}</span>
                {price && <strong style={{fontSize:16,color:"#a65d37"}}>{price}</strong>}
                {item.status === "ended" && <span style={endedBadgeStyle}>{t.market.ended}</span>}
              </div>
            </> : !isMobileViewport ? <div className={styles.webHeader}>
              <h1 className={styles.webTitle}>{item.title}</h1>
              <div className={styles.webMetadata}>
                <InternalLink href={isOwner ? "/archive" : `/user/${item.user_id}`} style={publisherLinkStyle}>{profile?.username || t.market.unset_username}</InternalLink>
                <span>{language === "zh" ? "发布" : "Posted"} {compactDate(item.published_at || item.created_at, false)}</span>
                {updated && <span>{language === "zh" ? "更新" : "Updated"} {compactDate(updated, false)}</span>}
                <span>{language === "zh" ? "浏览" : "Views"} {item.view_count ?? 0}</span>
                {savedCount}
                <span style={{display:"inline-flex",alignItems:"center",gap:6}}>
                  {favorite}
                  <MarketShareButton item={item} disabled={!online} />
                </span>
              </div>
              <div style={{ ...badgeRowStyle, alignItems: "center" }}>
                <span style={typeBadgeStyle}>{getMarketPostTypeLabel(item.post_type, language)}</span>
                <span style={categoryBadgeStyle}>{getMarketItemCategoryLabel(item.item_category, language)}</span>
                {price ? <strong style={{ color: "#a65d37", fontSize: 16, overflowWrap: "anywhere" }}>{price}</strong> : null}
                {item.status === "ended" ? <span style={endedBadgeStyle}>{t.market.ended}</span> : null}
              </div>
            </div> : <><div style={{ ...topRowStyle, marginTop: 0, flexWrap: "wrap" }}>
              <h1 style={{ ...titleStyle, fontSize: isMobileViewport ? 20 : 25, flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{item.title}</h1>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ display: "grid", gap: 2, textAlign: "right" }}>
                  <span style={timeStyle}>{t.market.published_time}: {formatPreciseDateTime(item.published_at || item.created_at)}</span>
                  {updated ? <span style={timeStyle}>{t.market.last_updated_time}: {formatPreciseDateTime(updated)}</span> : null}
                </div>
                {favorite}
                <MarketShareButton item={item} disabled={!online} />
              </div>
            </div>
            <div style={{ ...topRowStyle, marginTop: 0 }}>
              <div style={{ ...badgeRowStyle, alignItems: "center" }}>
                <span style={typeBadgeStyle}>{getMarketPostTypeLabel(item.post_type, language)}</span>
                <span style={categoryBadgeStyle}>{getMarketItemCategoryLabel(item.item_category, language)}</span>
                {price ? <strong style={{ color: "#a65d37", fontSize: 14, overflowWrap: "anywhere" }}>{price}</strong> : null}
                {item.status === "ended" ? <span style={endedBadgeStyle}>{t.market.ended}</span> : null}
              </div>
              <InternalLink href={isOwner ? "/archive" : `/user/${item.user_id}`} style={publisherLinkStyle}>
                {profile?.username || t.market.unset_username}
              </InternalLink>
            </div>
            </>}
            </div>
            <div className="listing-gallery" style={{display:"contents"}}>
            {coverImageUrl ? (
              <button
                type="button"
                onClick={() => openMarketLightbox(coverImageUrl)}
                aria-label={t.market.open_cover_preview}
                style={coverButtonStyle}
              >
                <img
                  src={coverThumbUrl || coverImageUrl}
                  alt={item.title}
                  style={android ? {...coverImageStyle,width:"100%",height:"auto",aspectRatio:"1",objectFit:"cover"} : coverImageStyle}
                />
              </button>
            ) : null}

            {additionalMarketMedia.length > 0 ? (
              <section style={android ? {marginTop:4} : marketMediaSectionStyle}>
                {!android && <div style={marketMediaTitleStyle}>{t.market.images}</div>}
                <div style={marketMediaGridStyle}>
                  {additionalMarketMedia.map((media) => {
                    const mediaImageUrl = media.display_url;
                    if (!mediaImageUrl) return null;
                    return (
                      <button
                        key={media.id}
                        type="button"
                        onClick={() => openMarketLightbox(mediaImageUrl)}
                        aria-label={t.market.open_image_preview}
                        style={marketMediaItemStyle}
                      >
                        <img
                          src={media.display_thumb_url || mediaImageUrl}
                          alt=""
                          style={marketMediaImageStyle}
                          loading="lazy"
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            </div>
            <div className="listing-details" style={{display:"contents"}}>
            {externalUrl ? (
              <section style={externalLinkBarStyle}>
                <span style={externalLinkLabelStyle}>{t.market.external_link}</span>
                <a
                  href={externalUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  style={externalLinkStyle}
                  onClick={onExternalLink ? (event) => { event.preventDefault(); onExternalLink(externalUrl); } : undefined}
                >
                  {externalUrl}
                </a>
              </section>
            ) : null}

            {transaction}
            {item.description ? (
              <section style={android ? {...descriptionBlockStyle, lineHeight:1.55} : descriptionBlockStyle}>{item.description}</section>
            ) : null}

            {hasSource && sourceArchiveId ? <section style={summaryInlineStyle}>
              <span style={summaryLabelStyle}>{t.market.source_link}</span>
              <InternalLink href={`/archive/${sourceArchiveId}`} style={archiveLinkStyle}>
                {archiveName || (language === "zh" ? "查看项目" : "View project")}{systemName ? ` · ${systemName}` : ""}
              </InternalLink>
            </section> : null}

            {isOwner ? (
              <div style={ownerButtonRowStyle}>
                <InternalLink href={`/market/${item.id}/edit`} style={editLinkStyle}>
                  <UiIcon name="edit" size={14} /> {t.market.edit}
                </InternalLink>

                {item.status === "ended" ? (
                  <button
                    type="button"
                    onClick={() => onStatus("active")}
                    disabled={working || !online}
                    style={primaryButtonStyle}
                  >
                    <UiIcon name="restore" size={14} /> {t.market.resume}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onStatus("ended")}
                    disabled={working || !online}
                    style={secondaryButtonStyle}
                  >
                    <UiIcon name="check" size={14} /> {t.market.mark_ended_short}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onDelete}
                  disabled={working || !online}
                  style={dangerButtonStyle}
                >
                  <UiIcon name="trash" size={14} /> {t.market.delete}
                </button>
              </div>
            ) : null}

            </div>
            {online ? <MarketCommentsSection
              marketPostId={item.id}
              postOwnerId={item.user_id}
              postStatus={item.status}
              currentUserId={currentUserId}
            /> : <section aria-label={t.market.messages}>{language === "zh" ? "联网后查看评论与咨询" : "Reconnect to view comments and consultations"}</section>}


          </section>

        </div>
      </main>

      {isLightboxOpen ? (
        <ArchiveLightbox
          images={lightboxImages}
          index={lightboxIndex}
          isMobileViewport={isMobileViewport}
          onChange={setLightboxIndex}
          onClose={() => {
            setLightboxImages([]);
            setLightboxIndex(0);
          }}
        />
      ) : null}
    </>
  );
}

function buildMarketLightboxImages(
  item: MarketPostDisplayRow,
  marketMedia: MarketMediaRow[],
  imageFallback: string,
  coverFallback: string
): LightboxImage[] {
  const seen = new Set<string>();
  const images: LightboxImage[] = [];

  function add(url?: string | null, alt?: string | null) {
    if (!url || seen.has(url)) return;
    seen.add(url);
    images.push({ url, alt: alt || item.title || imageFallback });
  }

  add(item.display_cover_image_url, item.title || coverFallback);

  marketMedia.forEach((media, index) => {
    add(media.display_url, `${item.title || imageFallback} ${index + 1}`);
  });

  return images;
}

function formatSourceRecordTime(value?: string | null) {
  return formatPreciseDateTime(value);
}

const pageStyle: CSSProperties = {
  minHeight: "100vh",
  background: "#f6f8f3",
  padding: "18px 12px 36px",
};

const shellStyle: CSSProperties = {
  width: "100%",
  maxWidth: 820,
  margin: "0 auto",
};

const backLinkStyle: CSSProperties = {
  display: "inline-block",
  color: "#587050",
  textDecoration: "none",
  fontSize: 14,
  marginBottom: 10,
};

const panelStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 18,
  padding: 16,
};

const topRowStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 10,
  alignItems: "center",
  marginTop: 10,
  marginBottom: 8,
};

const badgeRowStyle: CSSProperties = {
  display: "flex",
  gap: 6,
  flexWrap: "wrap",
};

const typeBadgeStyle: CSSProperties = {
  borderRadius: 999,
  background: "#edf4e8",
  color: "#4f7b45",
  padding: "3px 8px",
  fontSize: 12,
  fontWeight: 700,
};

const categoryBadgeStyle: CSSProperties = {
  borderRadius: 999,
  background: "#f5f3e8",
  color: "#7a6b35",
  padding: "3px 8px",
  fontSize: 12,
  fontWeight: 700,
};

const endedBadgeStyle: CSSProperties = {
  borderRadius: 999,
  background: "#f2f2f2",
  color: "#777",
  padding: "3px 8px",
  fontSize: 12,
  fontWeight: 700,
};

const timeStyle: CSSProperties = {
  color: "#8a9585",
  fontSize: 12,
  whiteSpace: "nowrap",
};

const titleStyle: CSSProperties = {
  margin: 0,
  color: "#1f2a1f",
  fontSize: 25,
  lineHeight: 1.35,
};

const summaryInlineStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "5px 8px",
  marginTop: 10,
  marginBottom: 12,
  padding: "8px 10px",
  border: "1px solid #e4ece0",
  background: "#fafcf8",
  borderRadius: 12,
};

const summaryInlineItemStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "baseline",
  gap: 5,
  minWidth: 0,
  maxWidth: "100%",
};

const summarySeparatorStyle: CSSProperties = {
  color: "#c1cbbb",
  fontSize: 12,
};

const sourceInlineNoteStyle: CSSProperties = {
  color: "#5f6a5b",
  fontSize: 13,
  lineHeight: 1.35,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  maxWidth: "100%",
};

const summaryLabelStyle: CSSProperties = {
  color: "#8a9585",
  fontSize: 12,
  fontWeight: 700,
  whiteSpace: "nowrap",
};

const summaryValueStyle: CSSProperties = {
  color: "#2f3a2f",
  fontSize: 14,
  lineHeight: 1.35,
};

const externalLinkBarStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  marginBottom: 12,
  padding: "8px 10px",
  border: "1px solid #e4ece0",
  background: "#fffdf6",
  borderRadius: 12,
};

const externalLinkLabelStyle: CSSProperties = {
  color: "#8a7a42",
  fontSize: 12,
  fontWeight: 700,
  whiteSpace: "nowrap",
};

const externalLinkStyle: CSSProperties = {
  color: "#4f7b45",
  fontSize: 14,
  fontWeight: 700,
  textDecoration: "none",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const coverButtonStyle: CSSProperties = {
  display: "block",
  width: "100%",
  padding: 0,
  border: "none",
  background: "transparent",
  cursor: "zoom-in",
};

const coverImageStyle: CSSProperties = {
  width: "100%",
  maxHeight: 420,
  objectFit: "cover",
  borderRadius: 16,
  border: "1px solid #e4ece0",
  background: "#f0f4ed",
};

const marketMediaSectionStyle: CSSProperties = {
  marginTop: 12,
  background: "#fafcf8",
  border: "1px solid #e4ece0",
  borderRadius: 16,
  padding: 12,
};

const marketMediaTitleStyle: CSSProperties = {
  color: "#5f6a5b",
  fontSize: 13,
  fontWeight: 700,
  marginBottom: 9,
};

const marketMediaGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))",
  gap: 8,
};

const marketMediaItemStyle: CSSProperties = {
  position: "relative",
  display: "block",
  width: "100%",
  padding: 0,
  textAlign: "left",
  color: "inherit",
  borderRadius: 12,
  overflow: "hidden",
  border: "1px solid #dfe8da",
  background: "#fff",
  cursor: "zoom-in",
};

const marketMediaImageStyle: CSSProperties = {
  width: "100%",
  aspectRatio: "1 / 1",
  objectFit: "cover",
  display: "block",
};

const publisherLinkStyle: CSSProperties = {
  color: "#4f7b45",
  textDecoration: "none",
  fontWeight: 700,
  fontSize: 14,
};

const archiveLinkStyle: CSSProperties = {
  color: "#4f7b45",
  textDecoration: "none",
  fontSize: 14,
  fontWeight: 700,
};

const sourceDetailInlineStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "baseline",
  gap: 6,
  flexWrap: "wrap",
};

const sourceDetailArchiveStyle: CSSProperties = {
  color: "#2f3a2f",
  fontSize: 14,
  fontWeight: 700,
};

const sourceDetailSystemStyle: CSSProperties = {
  color: "#4f7b45",
  fontSize: 12,
  fontWeight: 700,
  background: "#edf4e8",
  borderRadius: 999,
  padding: "2px 7px",
};

const sourceDetailTimeStyle: CSSProperties = {
  color: "#8a9585",
  fontSize: 12,
  fontWeight: 500,
};

const sourceDetailMissingStyle: CSSProperties = {
  color: "#4f7b45",
  fontSize: 14,
  fontWeight: 700,
};

const descriptionBlockStyle: CSSProperties = {
  marginTop: 14,
  color: "#2f3a2f",
  fontSize: 15,
  lineHeight: 1.8,
  whiteSpace: "pre-wrap",
};


const ownerButtonRowStyle: CSSProperties = {
  display: "flex",
  gap: 10,
  marginTop: 16,
  flexWrap: "wrap",
};

const editLinkStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 4, textDecoration: "none", border: 0, background: "transparent", color: "#40583a", padding: "5px 8px", cursor: "pointer", fontSize: 13 };
const primaryButtonStyle: CSSProperties = { ...editLinkStyle };
const secondaryButtonStyle: CSSProperties = { ...editLinkStyle };
const dangerButtonStyle: CSSProperties = { ...editLinkStyle, color: "#a34f48" };

const emptyStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 16,
  padding: 28,
  color: "#6f7b69",
  textAlign: "center",
};
