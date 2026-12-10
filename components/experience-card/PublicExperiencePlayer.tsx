"use client";

import Link from "@/components/navigation/InternalLink";
import styles from "@/components/experience-card/PublicExperienceFeed.module.css";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import GuardedRecordImage from "@/components/archive-detail/GuardedRecordImage";
import UiIcon from "@/components/ui/UiIcon";
import {
  buildExperienceCardVideoScenes,
  getExperienceCardVideoDuration,
  type ExperienceCardVideoImageSelection,
} from "@/lib/experience-card-video";
import type { ExperienceCardDetail } from "@/lib/experience-card-types";
import { useLanguage } from "@/lib/i18n/useLanguage";

function getPublicPlaybackSelection(detail: ExperienceCardDetail) {
  const mediaIds = detail.card.playback_media_ids;
  if (!Array.isArray(mediaIds)) return undefined;
  const selected = new Set(mediaIds);

  return Object.fromEntries(
    detail.records.map((record) => [
      record.id,
      record.media
        .filter((media) => selected.has(media.id))
        .map((media) => media.display_url || media.display_thumb_url || "")
        .filter(Boolean),
    ])
  ) as ExperienceCardVideoImageSelection;
}

export default function PublicExperiencePlayer({
  detail,
  active,
  fullscreen = false,
  showMeta = true,
}: {
  detail: ExperienceCardDetail;
  active: boolean;
  fullscreen?: boolean;
  showMeta?: boolean;
}) {
  const { language, t } = useLanguage();
  const [playhead, setPlayhead] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const [paused, setPaused] = useState(false);
  const scenes = useMemo(
    () =>
      buildExperienceCardVideoScenes(
        detail,
        getPublicPlaybackSelection(detail),
        undefined,
        "life-space.uk",
        language
      ),
    [detail, language]
  );
  const duration = useMemo(() => getExperienceCardVideoDuration(scenes), [scenes]);
  let remaining = playhead;
  const currentScene = scenes.find((scene, index) => {
    if (remaining < scene.duration || index === scenes.length - 1) return true;
    remaining -= scene.duration;
    return false;
  });
  const progress = duration > 0 ? Math.min(1, playhead / duration) : 0;

  useEffect(() => {
    if (!active || paused || seeking || duration <= 0) return;
    const timer = window.setInterval(() => {
      setPlayhead((time) => (time + 0.1) % duration);
    }, 100);
    return () => window.clearInterval(timer);
  }, [active, paused, seeking, duration]);

  if (!currentScene) return null;

  return (
    <article className={fullscreen ? styles.fullscreenPlayer : undefined} style={fullscreen ? fullscreenPlayerShellStyle : playerShellStyle} aria-label={detail.card.title}>
      <button
        type="button"
        onClick={() => setPaused((value) => !value)}
        aria-label={paused ? t.experience.play : t.experience.pause}
        style={fullscreen ? fullscreenStageButtonStyle : stageButtonStyle}
      >
        {currentScene.imageUrl ? (
          <GuardedRecordImage
            src={currentScene.imageUrl}
            alt=""
            style={sceneImageStyle} className={fullscreen ? styles.fullscreenPhoto : undefined}
          />
        ) : null}
        {!fullscreen ? <span style={sceneShadeStyle} /> : null}
        {fullscreen && currentScene.kind !== "outro" ? (
          <span style={fullscreenHeadingStyle}>
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{detail.author?.username || t.experience.default_user} · {detail.card.title}</span>
            {currentScene.kind !== "record" && currentScene.imageCount > 0 ? <span style={{ flexShrink: 0 }}>{language === "en" ? `${currentScene.imageCount} photos` : `共${currentScene.imageCount}张`}</span> : null}
          </span>
        ) : null}

        {currentScene.kind === "intro" ? (
          <span style={{...introStyle, background:"transparent", color:"#fff", padding:6, textShadow:"0 1px 2px #101710, 0 0 3px #101710, 0 0 1px #101710"}}>
            <span style={introBrandStyle}>{currentScene.subtitle}</span>
            <strong style={introTitleStyle}>{currentScene.title}</strong>
            <span style={introAuthorStyle}>{currentScene.text}</span>
          </span>
        ) : currentScene.kind === "outro" ? (
          <span style={{...introStyle, background:"transparent", color:"#fff", padding:6, textShadow:"0 1px 2px #101710, 0 0 3px #101710, 0 0 1px #101710"}}>
            <strong style={introTitleStyle}>{currentScene.title}</strong>
            <span style={introAuthorStyle}>{currentScene.text}</span>
            {currentScene.subtitle ? <span style={introBrandStyle}>{currentScene.subtitle}</span> : null}
          </span>
        ) : (
          <span style={{...(fullscreen ? fullscreenRecordCaptionStyle : recordCaptionStyle),background:"rgba(247,249,244,.65)",color:"#203622",textShadow:"none",padding:"6px 9px"}}>
            <span style={{...recordDateStyle,display:"flex",justifyContent:"space-between",gap:12}}>{currentScene.date}<span>{currentScene.imageIndex !== null && `${currentScene.imageIndex + 1}/${currentScene.imageCount}`}</span></span>
            {currentScene.text ? (
              <span style={recordTextStyle}>{currentScene.text}</span>
            ) : null}
            {currentScene.tags.length > 0 ? (
              <span style={tagRowStyle}>
                {currentScene.tags.map((tag) => (
                  <span key={tag} style={fullscreen ? { ...tagStyle, background: "transparent", padding: "1px 4px" } : tagStyle}>{tag}</span>
                ))}
              </span>
            ) : null}
          </span>
        )}

        {paused ? (
          <span style={fullscreen ? { ...pausedBadgeStyle, top: "calc(42px + var(--app-safe-area-top, 0px))", background: "rgba(0,0,0,.18)" } : pausedBadgeStyle}>
            <UiIcon name="record" size={18} /> {t.experience.paused}
          </span>
        ) : null}
      </button>

      {fullscreen ? (
        <input type="range" aria-label={language === "zh" ? "播放进度" : "Playback position"}
          min={0} max={duration} step={0.01} value={Math.min(playhead, duration)}
          onChange={(event) => setPlayhead(event.currentTarget.valueAsNumber)}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setSeeking(true); }}
          onLostPointerCapture={() => setSeeking(false)}
          style={fullscreenProgressTrackStyle} />
      ) : <span style={progressTrackStyle}>
        <span style={{ ...progressFillStyle, width: `${progress * 100}%` }} />
      </span>}

      {!fullscreen && showMeta ? <div style={metaStyle}>
        <div style={{ minWidth: 0 }}>
          <strong style={titleStyle}>{detail.card.title}</strong>
          <span style={authorStyle}>
            {detail.author?.username || t.experience.default_user}
            {detail.archive.title ? ` · ${detail.archive.title}` : ""}
          </span>
        </div>
        <Link href={`/experience-cards/${detail.card.id}`} style={detailLinkStyle}>
          {t.experience.view_details}
        </Link>
      </div> : null}
    </article>
  );
}

const playerShellStyle: CSSProperties = {
  width: "min(100%, 330px)",
  margin: "0 auto 16px",
  scrollSnapAlign: "start",
};
const fullscreenPlayerShellStyle: CSSProperties = {
  position: "relative",
  width: "100%",
  height: "100%",
  margin: 0,
  overflow: "hidden",
  background: "#101710",
};
const stageButtonStyle: CSSProperties = {
  position: "relative",
  width: "100%",
  aspectRatio: "9 / 16",
  maxHeight: "calc(100vh - 190px)",
  display: "block",
  overflow: "hidden",
  border: 0,
  borderRadius: 18,
  background: "linear-gradient(155deg, #344f35, #162417)",
  color: "#fff",
  padding: 0,
  textAlign: "left",
  cursor: "pointer",
  boxShadow: "0 12px 34px rgba(31, 48, 31, 0.18)",
};
const fullscreenStageButtonStyle: CSSProperties = {
  ...stageButtonStyle,
  height: "100%",
  maxHeight: "none",
  aspectRatio: "auto",
  borderRadius: 0,
  boxShadow: "none",
};
const sceneImageStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
};
const sceneShadeStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  background: "linear-gradient(180deg, rgba(8,17,9,.08) 35%, rgba(8,17,9,.78) 100%)",
};
const introStyle: CSSProperties = {
  position: "absolute",
  inset: "25% 10% auto",
  display: "grid",
  gap: 13,
  textAlign: "center",
  textShadow: "0 2px 12px rgba(0,0,0,.35)",
};
const introBrandStyle: CSSProperties = { fontSize: 13, letterSpacing: 1.2 };
const introTitleStyle: CSSProperties = { fontSize: 27, lineHeight: 1.3 };
const introAuthorStyle: CSSProperties = { fontSize: 14, opacity: 0.9 };
const recordCaptionStyle: CSSProperties = {
  position: "absolute",
  left: 16,
  right: 16,
  bottom: 18,
  display: "grid",
  gap: 7,
  padding: "13px 14px",
  borderRadius: 14,
  background: "rgba(15, 25, 15, 0.1)",
  backdropFilter: "blur(7px)",
};
const fullscreenHeadingStyle: CSSProperties = {
  position: "absolute", top: "calc(16px + var(--app-safe-area-top, 0px))", left: 54, right: 16,
  display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14, fontWeight: 600, lineHeight: 1.45,
  textShadow: "0 1px 2px #101710, 0 0 3px #101710, 0 0 1px #101710", color: "#fff", background: "transparent", borderRadius: 6, padding: "3px 7px", pointerEvents: "none",
};
const fullscreenRecordCaptionStyle: CSSProperties = {
  ...recordCaptionStyle,
  bottom: "calc(30px + var(--app-safe-area-bottom, 0px))",
  gap: 4, padding: "6px 9px", background: "rgba(15,25,15,.1)", backdropFilter: "none",
  color: "#fff", textShadow: "0 1px 2px #101710, 0 0 3px #101710, 0 0 1px #101710",
};
const recordDateStyle: CSSProperties = { fontSize: 12, opacity: 0.82 };
const recordTextStyle: CSSProperties = { fontSize: 15, lineHeight: 1.55 };
const tagRowStyle: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap" };
const tagStyle: CSSProperties = {
  padding: "3px 7px",
  borderRadius: 999,
  background: "rgba(255,255,255,.15)",
  fontSize: 11,
};
const pausedBadgeStyle: CSSProperties = {
  position: "absolute",
  top: 14,
  right: 14,
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  padding: "6px 9px",
  borderRadius: 999,
  background: "rgba(0,0,0,.48)",
  color: "#fff",
  fontSize: 12,
};
const progressTrackStyle: CSSProperties = {
  display: "block",
  height: 3,
  margin: "7px 5px 0",
  overflow: "hidden",
  borderRadius: 999,
  background: "#dfe7dc",
};
const fullscreenProgressTrackStyle: CSSProperties = {
  width: "calc(100% - 24px)", height: 32, touchAction: "none", accentColor: "#476a42",
  position: "absolute",
  left: 12,
  right: 12,
  bottom: "calc(4px + var(--app-safe-area-bottom, 0px))",
  zIndex: 4,
  margin: 0,
  background: "rgba(255,255,255,.28)",
};
const progressFillStyle: CSSProperties = {
  display: "block",
  height: "100%",
  borderRadius: 999,
  background: "#648c60",
  transition: "width .1s linear",
};
const metaStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  padding: "9px 4px 0",
};
const titleStyle: CSSProperties = {
  display: "block",
  overflow: "hidden",
  color: "#253725",
  fontSize: 15,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const authorStyle: CSSProperties = {
  display: "block",
  marginTop: 3,
  overflow: "hidden",
  color: "#768273",
  fontSize: 12,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const detailLinkStyle: CSSProperties = {
  flexShrink: 0,
  color: "#4f744d",
  fontSize: 13,
  fontWeight: 750,
  textDecoration: "none",
};
