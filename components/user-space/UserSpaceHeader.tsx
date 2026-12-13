import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import ArchiveLightbox from "@/components/archive-detail/ArchiveLightbox";
import UiIcon from "@/components/ui/UiIcon";
import Link from "@/components/navigation/InternalLink";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import UserAvatar from "@/components/social/UserAvatar";
import { useLanguage } from "@/lib/i18n/useLanguage";
import MobilePageHeader from "@/components/mobile/MobilePageHeader";

type Props = {
  onBack?: () => void;
  username: string;
  avatarUrl?: string | null;
  isSelf?: boolean;
  isFollowing?: boolean;
  followBusy?: boolean;
  onToggleFollow?: () => void;
};

export default function UserSpaceHeader({
  username,
  onBack,
  avatarUrl,
  isSelf = false,
  isFollowing = false,
  followBusy = false,
  onToggleFollow,
}: Props) {
  const { t, language } = useLanguage();
  const [preview, setPreview] = useState<"mobile" | "desktop" | null>(null);
  function avatar(mode: "mobile" | "desktop") {
    const image = mode === "mobile"
      ? <UserAvatar avatarUrl={avatarUrl || null} size={24} iconSize={13} />
      : <UserAvatar avatarUrl={avatarUrl || null} size={40} iconSize={18} />;
    if (!avatarUrl) return null;
    return (
      <button
        type="button"
        aria-label={language === "zh" ? "放大头像" : "View full avatar"}
        onClick={() => setPreview(mode)}
        style={{ display: "grid", placeItems: "center", minHeight: 40, minWidth: 40, border: 0, padding: 0, background: "transparent", cursor: "zoom-in" }}
      >
        {image}
      </button>
    );
  }
  const MobilePageHeaderForSpace = onBack ? MobilePageHeaderView : MobilePageHeader;
  const [navSlot, setNavSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (onBack) return;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setNavSlot(document.getElementById("visited-space-nav")));
    };
    sync();
    window.addEventListener("resize", sync);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", sync);
    };
  }, [onBack]);
  const renderFollowButton = () => !isSelf && onToggleFollow ? (
    <button
      type="button"
      disabled={followBusy}
      onClick={onToggleFollow}
      aria-pressed={isFollowing}
      style={{ ...mobileFollowButtonStyle, background: isFollowing ? "#edf5e9" : "transparent" }}
    >
      <UiIcon name={isFollowing ? "user-check" : "follow"} size={15} />
      {followBusy
        ? t.profile.public_profile.processing
        : isFollowing
          ? (language === "zh" ? "已关注" : "Following")
          : (language === "zh" ? "关注" : t.profile.public_profile.follow)}
    </button>
  ) : null;
  const desktopIdentity = (
    <div className="mobile-app-desktop-only" style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, justifyContent: "center" }}>
      {avatar("desktop")}
      <strong title={username} style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 16 }}>
        {username || t.profile.space.user_space}
      </strong>
      {isSelf ? <Link href="/archive" style={spaceButtonStyle}>{t.nav.my_space}</Link> : null}
    </div>
  );
  return (
    <>
    <MobilePageHeaderForSpace
      title={
        <span style={mobileTitleStyle}>
          {avatar("mobile")}
          <span style={mobileTitleTextStyle}>
            {username || t.profile.space.user_space}
          </span>
        </span>
      }
      right={onBack ? renderFollowButton() : null}
      titleText={username || t.profile.space.user_space}
      onBack={onBack}
      fallbackHref="/discover"
      ariaLabel={t.nav.back}

    />
    {!onBack && (navSlot ? createPortal(desktopIdentity, navSlot) : desktopIdentity)}
    {preview && avatarUrl && createPortal(
      <ArchiveLightbox
        images={[{ url: avatarUrl, alt: username }]}
        index={0}
        isMobileViewport={preview === "mobile"}
        onChange={() => {}}
        onClose={() => setPreview(null)}
      />,
      document.body,
    )}
    </>
  );
}

const mobileTitleStyle = {
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
} as const;

const mobileTitleTextStyle = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: 13,
  fontWeight: 650,
  letterSpacing: "-0.15px",
} as const;

const mobileFollowButtonStyle = {
  minHeight: 34,
  flexShrink: 0,
  gap: 4,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "max-content",
  border: "1px solid #d6e4d2",
  borderRadius: 999,
  background: "#f2f8ef",
  color: "#3f703e",
  padding: "0 9px",
  fontSize: 12,
  fontWeight: 750,
  whiteSpace: "nowrap",
  cursor: "pointer",
} as const;

const spaceButtonStyle = {
  minHeight: 38,
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: "1px solid #d6e4d2",
  borderRadius: 999,
  background: "#f2f8ef",
  color: "#3f703e",
  padding: "0 13px",
  textDecoration: "none",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
} as const;
