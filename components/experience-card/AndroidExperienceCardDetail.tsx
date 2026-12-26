"use client";
import { getExperienceCardPreview } from "@/lib/experience-card-preview";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getSystemNameHref, OverviewItem } from "./ExperienceOverview";
import { formatExperienceCardDate } from "@/lib/experience-cards";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import PublicExperiencePlayer, { getPublicPlaybackSelection } from "@/components/experience-card/PublicExperiencePlayer";
import { ExperienceFullscreenDetail } from "@/components/experience-card/PublicExperienceGallery";
import ExperienceCardTimeline from "@/components/experience-card/ExperienceCardTimeline";
import ExperienceCardInteractions from "@/components/experience-card/ExperienceCardInteractions";
import { buildExperienceCardVideoScenes, getExperienceCardVideoDuration } from "@/lib/experience-card-video";
import { formatCompactPlaybackDuration } from "@/lib/experience-card-playback";
import { incrementExperienceCardViewCount, loadExperienceCard } from "@/lib/experience-cards";
import type { ExperienceCardDetail } from "@/lib/experience-card-types";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function AndroidExperienceCardDetail({
  cardId,
  onBack,
}: {
  cardId: string;
  onBack: () => void;
}) {
  const { language, t } = useLanguage();
  const [detail, setDetail] = useState<ExperienceCardDetail | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [bookmarkTarget, setBookmarkTarget] = useState<HTMLSpanElement | null>(null);
  const [statsTarget, setStatsTarget] = useState<HTMLDivElement | null>(null);
  const [viewCount, setViewCount] = useState<number | null>(null);
  const countedViewCardRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadExperienceCard(cardId),
      supabase.auth.getUser(),
    ]).then(([value, auth]) => {
      if (!active) return;
      setDetail(value);
      setViewCount((current) => current ?? Number(value?.card.view_count || 0));
      if (value?.isPubliclyAvailable && countedViewCardRef.current !== cardId) {
        countedViewCardRef.current = cardId;
        void incrementExperienceCardViewCount(cardId).then((count) => {
          if (active && count !== null) setViewCount(count);
        });
      }
      setViewerId(auth.data.user?.id || null);
      setFailed(!value);
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setDetail(null);
      setFailed(true);
      setLoading(false);
    });
    return () => { active = false; };
  }, [cardId]);

  const preview = loading ? getExperienceCardPreview(cardId) : null;
  const title = detail?.card.title || preview?.title || (language === "zh" ? "经验卡详情" : "Experience details");
  const scenes = useMemo(() => detail ? buildExperienceCardVideoScenes(detail, getPublicPlaybackSelection(detail), undefined, "life-space.uk", language) : [], [detail, language]);
  const days = detail?.records.map(r => Date.parse(r.record_time)).filter(Number.isFinite) ?? [];
  const span = days.length ? 1 + Math.floor((Math.max(...days)-Math.min(...days))/86400000) : 0;
  const systemName = detail?.archive.system_name || detail?.archive.species_name_snapshot || "";
  return (
    <div data-android-shell-page="experience-detail">
      <MobilePageHeaderView
        title={title}
        right={detail && viewerId !== detail.card.user_id ? <span ref={setBookmarkTarget} style={{display:"inline-flex"}} /> : undefined}
        titleText={title}
        showBack
        ariaLabel={language === "zh" ? "返回经验" : "Back to experience"}
        onBack={onBack}
      />
      {loading ? (
        <section aria-busy="true" className="app-detail-frame">
          {preview?.coverUrl ? <img src={preview.coverUrl} alt="" fetchPriority="high" /> : <div />}
          <div /><div />
        </section>
      ) : failed || !detail ? (
        <section style={stateStyle}>{language === "zh" ? "这张经验卡暂时无法加载。" : "This experience card is unavailable."}</section>
      ) : (
        <main style={pageStyle}>
          <div ref={setStatsTarget} />

          <div
            style={playerWrapStyle}
            role="button"
            tabIndex={0}
            aria-label={language === "zh" ? "点击画面全屏" : "Open full screen"}
            onClick={() => setFullscreen(true)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setFullscreen(true);
              }
            }}
          >
            <PublicExperiencePlayer detail={detail} active showMeta={false} />
          </div>

          <section style={{...heroStyle, display: "grid", gap: 5, marginTop: 12}} data-app-overview>
            <OverviewItem label={t.experience.user} value={detail.author?.username || t.experience.default_user} href={`/user/${detail.card.user_id}`} />
            <OverviewItem label={t.experience.project} value={detail.archive.title || t.experience.view_project} href={`/archive/${detail.archive.id}`} />
            <OverviewItem label={t.experience.system_name} value={systemName || t.experience.not_filled}
              href={getSystemNameHref({category:detail.archive.category, speciesId:detail.archive.species_id, systemName})} />
            <OverviewItem label={t.experience.records} value={`${span}${t.experience.day_suffix} · ${detail.records.length}${t.experience.record_suffix}`} />
            <OverviewItem label={language === "zh" ? "播放时长" : "Duration"} value={formatCompactPlaybackDuration(getExperienceCardVideoDuration(scenes))} />
            <OverviewItem label={t.experience.created} value={formatExperienceCardDate(detail.card.created_at) || t.experience.time_missing} />
            {detail.card.description && <p style={{...descriptionStyle,gridColumn:"1 / -1"}}>{detail.card.description}</p>}
          </section>
          <ExperienceCardInteractions
            cardId={detail.card.id}
            cardOwnerId={detail.card.user_id}
            currentUserId={viewerId}
            isPublic={detail.isPubliclyAvailable}
            statsTarget={statsTarget}
            androidDetail
            bookmarkTarget={bookmarkTarget}
            viewCount={viewCount ?? Number(detail.card.view_count || 0)}
          />
          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>{language === "zh" ? "记录过程" : "Timeline"}</h2>
            <ExperienceCardTimeline archive={detail.archive} records={detail.records} />
          </section>
        </main>
      )}
      {fullscreen && detail ? (
        <ExperienceFullscreenDetail detail={detail} onClose={() => setFullscreen(false)} />
      ) : null}
    </div>
  );
}

const pageStyle: CSSProperties = {
  padding: "10px 12px calc(84px + var(--app-safe-area-bottom, 0px))",
  background: "#f6f8f3",
  minHeight: "100vh",
};

const stateStyle: CSSProperties = {
  margin: 14,
  padding: 18,
  borderRadius: 15,
  background: "#fff",
  color: "#667163",
  textAlign: "center",
};

const heroStyle: CSSProperties = {
  marginBottom: 12,
  padding: "14px 14px 12px",
  border: "1px solid #e3eadf",
  borderRadius: 16,
  background: "#fff",
};

const descriptionStyle: CSSProperties = {
  margin: "10px 0 0",
  color: "#40503d",
  fontSize: 14,
  lineHeight: 1.65,
  whiteSpace: "pre-wrap",
};

const sectionStyle: CSSProperties = {
  marginTop: 12,
  padding: 14,
  border: "1px solid #e3eadf",
  borderRadius: 16,
  background: "#fff",
};

const sectionTitleStyle: CSSProperties = {
  margin: "0 0 12px",
  color: "#2f422e",
  fontSize: 16,
  fontWeight: 850,
};

const playerWrapStyle: CSSProperties = {
  position: "relative",
  cursor: "pointer",
};
