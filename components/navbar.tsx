"use client";
import LanguageSwitcher from "@/components/LanguageSwitcher";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { MARKET_NOTIFICATION_FILTER } from "@/lib/notification-types";
import type { AppProfile, SupabaseUser } from "@/lib/domain-types";
import UiIcon from "@/components/ui/UiIcon";
import { useLanguage } from "@/lib/i18n/useLanguage";
import type { TranslationDictionary } from "@/lib/i18n";
import { buildLoginHref } from "@/lib/auth-return";
import QuickCaptureNavAction from "@/components/quick-record/QuickCaptureNavAction";
import BrandMark from "@/components/BrandMark";
import MobilePageHeader from "@/components/mobile/MobilePageHeader";
import MobileBottomNavigationView, {
  type MobileBottomNavigationItem,
} from "@/components/mobile/MobileBottomNavigationView";
import { getMobilePrimaryNavigationDescriptors } from "@/components/mobile/mobilePrimaryNavigation";
import { clearCloudOfflineCacheOnExplicitLogout } from "@/lib/cloud-offline-cache-session";

type MobileArchiveTitleInfo = {
  archiveId: string;
  ownerId: string;
  title: string;
  systemName: string;
  href: string | null;
} | null;

export default function Navbar() {
  const { t } = useLanguage();
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [username, setUsername] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const unreadRequestSeq = useRef(0);

  const pathname = usePathname();
  const router = useRouter();
  const [isCompact, setIsCompact] = useState(false);
  const [mobileTitle, setMobileTitle] = useState("");
  const [mobileArchiveTitleInfo, setMobileArchiveTitleInfo] =
    useState<MobileArchiveTitleInfo>(null);
  const [desktopDiscoverTab, setDesktopDiscoverTab] = useState<
    "feed" | "following"
  >("feed");

  async function loadProfile(userId: string) {
    const { data } = await supabase
      .from("profiles")
      .select("username")
      .eq("id", userId)
      .maybeSingle();

    const profile = (data as AppProfile | null) || null;
    setUsername(profile?.username || "");
  }

  async function loadAdminFlag(userId: string) {
    const { data, error } = await supabase.rpc("is_app_admin", {
      p_user_id: userId,
    });

    if (error) {
      console.error("load admin flag error:", error);
      setIsAdmin(false);
      return;
    }

    setIsAdmin(Boolean(data));
  }

  async function loadUnreadCount(userId: string) {
    const requestId = unreadRequestSeq.current + 1;
    unreadRequestSeq.current = requestId;

    const { count, error } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("is_read", false)
      .not("type", "in", MARKET_NOTIFICATION_FILTER);

    if (requestId !== unreadRequestSeq.current) return;

    if (error) {
      // 通知数量不是核心功能；开发环境里 Supabase auth/fetch 偶尔会因重复请求出现 AbortError。
      // 这里降级为 0，避免每次后台操作都刷一条控制台错误。
      setUnreadCount(0);
      return;
    }

    setUnreadCount(count || 0);
  }

  useEffect(() => {
    function updateCompact() {
      setIsCompact(window.innerWidth < 760);
    }

    updateCompact();
    window.addEventListener("resize", updateCompact);

    return () => window.removeEventListener("resize", updateCompact);
  }, []);

  useEffect(() => {
    function syncDiscoverTab() {
      const isFollowing =
        pathname === "/discover" &&
        new URLSearchParams(window.location.search).get("tab") === "following";
      setDesktopDiscoverTab(isFollowing ? "following" : "feed");
    }

    function handleDiscoverTabChange(event: Event) {
      const tab = (event as CustomEvent<"feed" | "following">).detail;
      setDesktopDiscoverTab(tab === "following" ? "following" : "feed");
    }

    syncDiscoverTab();
    window.addEventListener("popstate", syncDiscoverTab);
    window.addEventListener("discover-tab-change", handleDiscoverTabChange);

    return () => {
      window.removeEventListener("popstate", syncDiscoverTab);
      window.removeEventListener(
        "discover-tab-change",
        handleDiscoverTabChange,
      );
    };
  }, [pathname]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        setUser(data.user);
        void loadProfile(data.user.id);
        void loadUnreadCount(data.user.id);
        void loadAdminFlag(data.user.id);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user || null;

      setUser(currentUser);

      if (currentUser) {
        void loadProfile(currentUser.id);
        void loadUnreadCount(currentUser.id);
        void loadAdminFlag(currentUser.id);
      } else {
        setUsername("");
        setUnreadCount(0);
        setIsAdmin(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    function handleNotificationChanged() {
      if (user?.id) {
        void loadUnreadCount(user.id);
      }
    }

    window.addEventListener("notifications-changed", handleNotificationChanged);

    return () => {
      window.removeEventListener(
        "notifications-changed",
        handleNotificationChanged,
      );
    };
  }, [user?.id]);

  useEffect(() => {
    let cancelled = false;
    const archiveDetailPath = getArchiveDetailPath(pathname);

    async function loadMobileTitle() {
      if (!archiveDetailPath) return;
      const archiveId = archiveDetailPath.split("/").pop();
      if (!archiveId) return;

      const { data } = await supabase
        .from("archives")
        .select("title, category, species_id, species_name_snapshot, system_name, user_id")
        .eq("id", archiveId)
        .maybeSingle();

      if (!cancelled) {
        const title = String(data?.title || t.nav.project);
        const systemName =
          data?.category === "plant"
            ? String(data?.species_name_snapshot || "")
            : String(data?.system_name || "");

        setMobileTitle(title);
        setMobileArchiveTitleInfo({
          archiveId,
          ownerId: String(data?.user_id || ""),
          title,
          systemName,
          href:
            data?.category === "plant" && data?.species_id
              ? `/plant/${data.species_id}?fromArchive=${encodeURIComponent(archiveId)}`
              : null,
        });
      }
    }

    const timeoutId = window.setTimeout(() => {
      if (cancelled) return;

      setMobileArchiveTitleInfo(null);

      if (!archiveDetailPath) {
        setMobileTitle(getMobilePageTitle(pathname, t));
        return;
      }

      setMobileTitle(t.nav.project);
      void loadMobileTitle();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [pathname, t, user?.id]);

  async function handleLogout() {
    await clearCloudOfflineCacheOnExplicitLogout(user);
    await supabase.auth.signOut({ scope: "local" });
    router.push("/login");
  }

  const archiveDetailPath = getArchiveDetailPath(pathname);
  const canShowMobileCreateAction = Boolean(
    user &&
      shouldShowMobileCreateAction(pathname) &&
      (!archiveDetailPath ||
        (mobileArchiveTitleInfo?.archiveId === archiveDetailPath.split("/").pop() &&
          mobileArchiveTitleInfo?.ownerId === user.id)),
  );

  function isActive(path: string) {
    return pathname === path || pathname.startsWith(`${path}/`);
  }

  if (isCompact) {
    const pageOwnsMobileTopNav = hasPageManagedMobileTopNav(pathname);
    const mobileHeaderTitle = mobileArchiveTitleInfo ? (
      <>
        <span style={mobileArchiveTitleTextStyle}>
          {mobileArchiveTitleInfo.title}
        </span>
        {mobileArchiveTitleInfo.systemName ? (
          <>
            <span style={mobileArchiveTitleDotStyle}> · </span>
            {mobileArchiveTitleInfo.href ? (
              <Link
                href={mobileArchiveTitleInfo.href}
                style={mobileArchiveTitleLinkStyle}
              >
                {mobileArchiveTitleInfo.systemName}
              </Link>
            ) : (
              <span style={mobileArchiveTitleSystemStyle}>
                {mobileArchiveTitleInfo.systemName}
              </span>
            )}
          </>
        ) : null}
      </>
    ) : (
      mobileTitle || t.nav.brand
    );

    const mobileHeaderActions = (
      <div style={mobileTopActionGroupStyle}>
        {!user ? <LanguageSwitcher compact /> : null}
        {isMobileDiscoverIndexPath(pathname) ? (
          <button
            type="button"
            onClick={() => {
              const tab = new URLSearchParams(window.location.search).get("tab");
              if (tab === "following") {
                window.dispatchEvent(new Event("mobile-discover-follow-search-request"));
                return;
              }

              router.push("/discover/search");
            }}
            style={mobileSearchButtonStyle}
          >
            {t.nav.search}
          </button>
        ) : canShowMobileCreateAction ? (
          <Link
            href={getMobileCreateHref(pathname, true)}
            style={mobileCreateButtonStyle}
            aria-label={getMobileCreateLabel(pathname, t.nav)}
            title={getMobileCreateLabel(pathname, t.nav)}
            onClick={(event) => {
              if (getArchiveDetailPath(pathname)) {
                event.preventDefault();
                window.dispatchEvent(new Event("mobile-add-record-request"));
              }
            }}
          >
            <UiIcon name="plus" size={16} /> {getMobileCreateLabel(pathname, t.nav)}
          </Link>
        ) : !user && shouldShowMobileLoginAction(pathname) ? (
          <Link href={buildLoginHref(pathname)} style={mobileLoginActionStyle}>
            {t.nav.login}
          </Link>
        ) : null}
      </div>
    );

    return (
      <>
        {!pageOwnsMobileTopNav ? (
          <MobilePageHeader
            title={mobileHeaderTitle}
            titleText={
              mobileArchiveTitleInfo?.systemName
                ? `${mobileArchiveTitleInfo.title} · ${mobileArchiveTitleInfo.systemName}`
                : mobileTitle || t.nav.brand
            }
            fallbackHref={getMobileBackFallback(pathname)}
            showBack={shouldShowMobileBackButton(pathname)}
            ariaLabel={t.nav.back}
            right={isMobileDiscoverIndexPath(pathname) || canShowMobileCreateAction || !user ? mobileHeaderActions : undefined}
          />
        ) : null}

        <MobileBottomNav
          pathname={pathname}
          user={user}
          discoverTab={desktopDiscoverTab}
          archiveOwnerId={mobileArchiveTitleInfo?.ownerId || null}
          labels={t.nav}
        />
      </>
    );
  }

  return (
    <nav className="desktop-navigation" data-visiting={pathname.startsWith("/user/") || undefined} style={pathname.startsWith("/user/") ? {
      ...getNavStyle(isCompact),
      display: "grid",
      gridTemplateColumns: "minmax(0, 1fr) auto minmax(max-content, 1fr)",
    } : getNavStyle(isCompact)}>
      <div style={getLeftGroupStyle(isCompact)}>
        <Link href="/" style={brandStyle}>
          <BrandMark size={24} tone="quiet" />
          <span>{t.nav.brand}</span>
        </Link>

        <div className="desktop-links" style={getNavItemsWrapStyle(isCompact)}>
          <NavItem
            href="/discover"
            active={(isActive("/discover") && desktopDiscoverTab === "feed") || isActive("/experience")}
            onClick={() => {
              setDesktopDiscoverTab("feed");
              window.dispatchEvent(
                new CustomEvent("discover-tab-change", { detail: "feed" }),
              );
            }}
          >
            {t.nav.discover}
          </NavItem>

          <NavItem
            href={user ? "/follow" : buildLoginHref("/follow")}
            active={pathname.startsWith("/follow") || (pathname === "/discover" && desktopDiscoverTab === "following")}
          >
            {t.nav.following}
          </NavItem>

          <NavItem
            href={user ? "/archive" : buildLoginHref("/archive")}
            active={
              pathname === "/archive" || pathname === "/archive/new" || pathname === "/experience-cards" || pathname === "/experience-cards/new" || pathname.startsWith("/video-cards")
            }
          >
            {t.nav.personal_space}
          </NavItem>

          <NavItem href="/plant" active={isActive("/plant")}>
            {t.nav.guide}
          </NavItem>

          <NavItem href="/market" active={isActive("/market")}>
            {t.nav.market}
          </NavItem>
        </div>
      </div>

      {pathname.startsWith("/user/") && (
        <div id="visited-space-nav" style={{ minWidth: 0, maxWidth: "min(36vw, 440px)", flex: "0 1 auto" }} />
      )}
      {user ? (
        <div style={getUserAreaStyle(isCompact)}>
          <DesktopUtilityActions feedbackLabel={t.feedback} />

          <Link href="/notifications" style={notificationStyle} title={t.nav.notification}>
            <UiIcon name="bell" size={18} />
            {unreadCount > 0 ? (
              <span style={notificationBadgeStyle}>
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            ) : null}
          </Link>

          {isAdmin ? (
            <Link
              href="/admin/memberships"
              style={adminLinkStyle(isActive("/admin"))}
              title={t.nav.manage_members}
            >
              {t.nav.admin}
            </Link>
          ) : null}

          <Link href="/profile" style={getProfileLinkStyle(isCompact)} aria-label={t.profile.settings_title} title={t.profile.settings_title}>
            <UiIcon name="user" size={18} />
          </Link>
          <Link href="/profile" style={{ ...getProfileLinkStyle(isCompact), position: "relative", pointerEvents: "auto", zIndex: 1 }}>
            {username || t.nav.username_unset}
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            style={logoutButtonStyle}
          >
            {t.nav.logout}
          </button>
        </div>
      ) : (
        <div style={getGuestAreaStyle(isCompact)}>
          <LanguageSwitcher compact />
          <DesktopUtilityActions feedbackLabel={t.feedback} />

          <Link href={buildLoginHref(pathname)} style={loginLinkStyle}>
            {t.nav.login}
          </Link>
          {pathname !== "/" ? (
            <Link href="/register" style={registerLinkStyle}>
              {t.nav.register}
            </Link>
          ) : null}
        </div>
      )}
    </nav>
  );
}

function DesktopUtilityActions({ feedbackLabel }: { feedbackLabel: string }) {
  return (
    <>
      <div style={desktopUtilityGroupStyle}>
        <Link href="/feedback" style={desktopFeedbackLinkStyle}>
          {feedbackLabel}
        </Link>
      </div>
      <span aria-hidden="true" style={desktopUtilityDividerStyle} />
    </>
  );
}

function MobileBottomNav({
  pathname,
  user,
  discoverTab,
  archiveOwnerId,
  labels,
}: {
  pathname: string;
  user: SupabaseUser | null;
  discoverTab: "feed" | "following";
  archiveOwnerId: string | null;
  labels: TranslationDictionary["nav"];
}) {
  const archiveDetailPath = getArchiveDetailPath(pathname);
  const isOtherUsersArchive = Boolean(
    archiveDetailPath && archiveOwnerId && archiveOwnerId !== user?.id,
  );
  const isPublicExperienceDetail = /^\/experience-cards\/[^/]+$/.test(pathname);
  const isPersonalExperiencePath =
    pathname === "/experience-cards" ||
    pathname === "/experience-cards/new" ||
    pathname.endsWith("/edit");
  const isHomeSection =
    pathname.startsWith("/discover/") ||
    isPathActive(pathname, "/experience") ||
    isPathActive(pathname, "/plant") ||
    pathname.startsWith("/user/") ||
    isOtherUsersArchive ||
    isPublicExperienceDetail;
  const isPersonalSection =
    pathname.startsWith("/profile") ||
    (isPathActive(pathname, "/archive") && !isOtherUsersArchive) ||
    isPersonalExperiencePath || pathname.startsWith("/video-cards");

  const baseItems = getMobilePrimaryNavigationDescriptors({
    home: labels.home,
    following: labels.following,
    market: labels.market,
    me: labels.me,
  });
  const items: [
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
  ] = baseItems.map((item) => {
    if (item.id === "home") {
      return {
        ...item,
        href: "/discover",
        active:
          (pathname === "/discover" && discoverTab === "feed") ||
          isHomeSection,
        onSelect: () => {
          window.dispatchEvent(
            new CustomEvent("discover-tab-change", { detail: "feed" }),
          );
        },
      };
    }
    if (item.id === "following") {
      return {
        ...item,
        href: user ? "/follow" : buildLoginHref("/follow"),
        active: pathname.startsWith("/follow"),
      };
    }
    if (item.id === "market") {
      return {
        ...item,
        href: "/market",
        active: isPathActive(pathname, "/market"),
      };
    }
    return {
      ...item,
      href: user ? "/archive" : buildLoginHref("/archive"),
      active: isPersonalSection,
    };
  }) as [
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
  ];
  const currentLocalArchiveId =
    pathname.match(/^\/local\/archive\/([^/]+)$/)?.[1] || null;
  const currentCloudArchiveId =
    archiveDetailPath && archiveOwnerId === user?.id
      ? archiveDetailPath.split("/").pop() || null
      : null;

  return (
    <MobileBottomNavigationView
      ariaLabel={labels.mobile_navigation}
      items={items}
      centerAction={<QuickCaptureNavAction
        pathname={pathname}
        cloudArchiveId={currentCloudArchiveId}
        localArchiveId={currentLocalArchiveId}
      />}
      renderItem={(item, content, style) => (
        <Link
          href={item.href || "/"}
          style={style}
          onClick={item.onSelect}
          aria-current={item.active ? "page" : undefined}
        >
          {content}
        </Link>
      )}
    />
  );
}

function NavItem({
  href,
  active,
  onClick,
  children,
}: {
  href: string;
  active: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Link href={href} style={navLinkStyle(active)} onClick={onClick}>
      {children}
    </Link>
  );
}

function isPathActive(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

function getArchiveDetailPath(pathname: string) {
  const match = pathname.match(/^\/archive\/([^/]+)$/);
  const segment = match?.[1] || "";
  if (!segment || ["new", "plans", "interests"].includes(segment)) return null;
  return pathname;
}

function isMobileDiscoverIndexPath(pathname: string) {
  return pathname === "/discover";
}

function hasPageManagedMobileTopNav(pathname: string) {
  if ([
    "/discover",
    "/discover/search",
    "/experience",
    "/experience/search",
    "/plant",
    "/follow",
    "/market",
    "/market/mine",
    "/archive",
    "/experience-cards",
    "/video-cards",
    "/profile",
    "/profile/recent",
    "/profile/project-categories",
    "/admin/guides",
    "/app-update",
  ].includes(pathname)) return true;

  return (
    pathname.startsWith("/user/") ||
    pathname.startsWith("/legal") ||
    pathname.startsWith("/plant/") ||
    pathname.startsWith("/local/archive/") ||
    Boolean(getArchiveDetailPath(pathname)) ||
    pathname === "/archive/interests" ||
    /^\/experience-cards\/[^/]+$/.test(pathname)
  );
}

function shouldShowMobileBackButton(pathname: string) {
  return ![
    "/",
    "/discover",
    "/experience",
    "/plant",
    "/follow",
    "/market",
    "/archive",
    "/profile",
  ].includes(pathname);
}

function getMobileBackFallback(pathname: string) {
  if (pathname.startsWith("/app-update")) return "/profile";
  if (pathname.startsWith("/download/android")) return "/";
  if (pathname.startsWith("/archive")) return "/archive";
  if (pathname.startsWith("/experience-cards")) return "/archive";
  if (pathname.startsWith("/experience")) return "/experience";
  if (pathname.startsWith("/plant")) return "/plant";
  if (pathname.startsWith("/market")) return "/market";
  if (pathname.startsWith("/profile")) return "/profile";
  if (pathname.startsWith("/membership")) return "/profile";
  if (pathname.startsWith("/notifications")) return "/archive";
  if (pathname.startsWith("/user")) return "/discover";
  if (pathname.startsWith("/feedback") || pathname.startsWith("/report") || pathname.startsWith("/admin/support") || pathname.startsWith("/legal")) {
    return "/profile";
  }
  return "/discover";
}

function shouldShowMobileProfileEntry(pathname: string) {
  return ["/discover", "/archive", "/plant", "/market", "/profile"].includes(
    pathname,
  );
}

function shouldShowMobileCreateAction(pathname: string) {
  void pathname;
  return false;
}

function shouldShowMobileLoginAction(pathname: string) {
  return (
    !shouldShowMobileProfileEntry(pathname) &&
    !pathname.startsWith("/login") &&
    !pathname.startsWith("/register")
  );
}

function getMobileCreateHref(pathname: string, hasUser: boolean) {
  if (!hasUser) return "/login";

  const archiveDetailPath = getArchiveDetailPath(pathname);
  if (archiveDetailPath) return `${archiveDetailPath}#add-record`;

  return "/archive/new";
}

function getMobileCreateLabel(pathname: string, labels: TranslationDictionary["nav"]) {
  return getArchiveDetailPath(pathname) ? labels.add_record : labels.new_project;
}

function getMobilePageTitle(pathname: string, copy: TranslationDictionary) {
  const labels = copy.nav;
  const marketLabels = copy.market;
  const settingsTitles: Record<string, string> = {
    "/app-update": copy.app_update.title,
    "/download/android": copy.android_download.title,
    "/profile": copy.profile.settings_title,
    "/profile/project-categories": copy.archive_workspace.group_settings_title,
    "/profile/recent": copy.profile.recent.title,
    "/profile/activity": copy.nav.discover === "发现" ? "评论和留言" : "Comments & messages",
    "/profile/flowers": copy.profile.helpful_page.title,
    "/profile/helpful": copy.profile.helpful_page.title,
    "/profile/followers": copy.profile.followers_page.title,
    "/profile/trash": copy.profile.trash_page.title,
    "/membership": copy.membership_page.title,
    "/membership/payment": copy.membership_page.payment_page_title,
    "/membership/benefits": copy.membership_page.benefits_rules_title,
    "/feedback": copy.feedback_and_contact,
    "/report": copy.report_title,
    "/admin/support": copy.support_admin_title,
  };
  if (settingsTitles[pathname]) return settingsTitles[pathname];
  if (pathname === "/archive") return labels.my_space;
  if (pathname === "/") return labels.brand;
  if (pathname.startsWith("/quick-record")) return labels.add_record;
  if (pathname.startsWith("/experience-cards")) return labels.my_experience_cards;
  if (pathname.startsWith("/experience")) return labels.experience;
  if (pathname.startsWith("/discover")) return labels.discover;
  if (pathname.startsWith("/follow")) return labels.following;
  if (pathname.startsWith("/plant")) return labels.guide;
  if (pathname.startsWith("/profile")) return labels.me;
  if (pathname.startsWith("/notifications")) return labels.notification;
  if (pathname.startsWith("/membership")) return labels.cloud_membership;
  if (pathname.startsWith("/archive/new")) return labels.new_project;
  if (pathname === "/market/new") return marketLabels.new_title;
  if (pathname === "/market/mine") return marketLabels.mine_title;
  if (pathname === "/market/messages") return marketLabels.messages_title;
  if (/^\/market\/[^/]+\/edit$/.test(pathname)) return marketLabels.edit_title;
  if (/^\/market\/[^/]+$/.test(pathname)) return marketLabels.detail_title;
  if (pathname.startsWith("/market")) return labels.market;
  if (pathname.startsWith("/login")) return labels.login;
  if (pathname.startsWith("/register")) return labels.register;
  return labels.brand;
}

function getNavStyle(compact: boolean): CSSProperties {
  return {
    position: "sticky",
    top: 0,
    zIndex: 100,
    display: "flex",
    flexDirection: compact ? "column" : "row",
    justifyContent: compact ? "flex-start" : "space-between",
    alignItems: compact ? "stretch" : "center",
    gap: compact ? 8 : 16,
    padding: compact ? "8px 12px" : "10px 16px",
    borderBottom: "1px solid #e4ece0",
    background: "rgba(255,255,255,0.96)",
    backdropFilter: "blur(10px)",
    boxSizing: "border-box",
  };
}

const mobileArchiveTitleTextStyle: CSSProperties = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  verticalAlign: "bottom",
};

const mobileArchiveTitleDotStyle: CSSProperties = {
  color: "#8a9685",
  fontWeight: 600,
};

const mobileArchiveTitleSystemStyle: CSSProperties = {
  color: "#53694d",
  fontWeight: 700,
};

const mobileArchiveTitleLinkStyle: CSSProperties = {
  ...mobileArchiveTitleSystemStyle,
  textDecoration: "underline",
  textUnderlineOffset: 3,
};

const mobileTopActionGroupStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  flexShrink: 0,
};

const mobileCreateButtonStyle: CSSProperties = {
  minWidth: 0,
  height: 34,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 999,
  border: "1px solid #cfe0c8",
  background: "#f3f9ef",
  color: "#2f6a31",
  textDecoration: "none",
  fontSize: 13,
  lineHeight: 1,
  fontWeight: 800,
  padding: "0 11px",
  whiteSpace: "nowrap",
  flexShrink: 0,
};

const mobileSearchButtonStyle: CSSProperties = {
  ...mobileCreateButtonStyle,
  border: "1px solid #dfe8da",
  background: "#fff",
  color: "#40583a",
};

const mobileLoginActionStyle: CSSProperties = {
  height: 34,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 999,
  border: "1px solid #dfe8da",
  background: "#fff",
  color: "#40583a",
  textDecoration: "none",
  fontSize: 13,
  lineHeight: 1,
  fontWeight: 800,
  padding: "0 12px",
  whiteSpace: "nowrap",
  flexShrink: 0,
};

function getLeftGroupStyle(compact: boolean): CSSProperties {
  return {
    display: "flex",
    flexDirection: compact ? "column" : "row",
    alignItems: compact ? "stretch" : "center",
    gap: compact ? 8 : 16,
    minWidth: 0,
    flex: compact ? "none" : 1,
  };
}

const brandStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  textDecoration: "none",
  color: "#1f2a1f",
  fontWeight: 800,
  letterSpacing: 0.5,
  whiteSpace: "nowrap",
  fontSize: 16,
};

function getNavItemsWrapStyle(compact: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: compact ? 3 : 4,
    minWidth: 0,
    width: compact ? "100%" : undefined,
    overflowX: "auto",
    scrollbarWidth: "none",
    paddingBottom: compact ? 2 : 0,
  };
}

function navLinkStyle(active: boolean): CSSProperties {
  return {
    textDecoration: "none",
    color: active ? "#1a1c1a" : "#40423f",
    background: active ? "#cbdac3" : "transparent",
    fontSize: 16,
    fontWeight: active ? 700 : 600,
    padding: "7px 11px",
    borderRadius: 999,
    whiteSpace: "nowrap",
    lineHeight: 1.2,
  };
}

function getUserAreaStyle(compact: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: compact ? 8 : 10,
    fontSize: compact ? 12 : 13,
    justifyContent: compact ? "flex-start" : "flex-end",
    minWidth: 0,
    maxWidth: "100%",
    overflowX: compact ? "auto" : "visible",
    whiteSpace: "nowrap",
  };
}

const notificationStyle: CSSProperties = {
  position: "relative",
  textDecoration: "none",
  color: "#1f2a1f",
  fontSize: 17,
  lineHeight: 1,
  padding: "4px 5px",
  borderRadius: 999,
};

const desktopUtilityGroupStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  flexShrink: 0,
};

const desktopFeedbackLinkStyle: CSSProperties = {
  minHeight: 28,
  display: "inline-flex",
  alignItems: "center",
  padding: "0 6px",
  color: "#4f6448",
  fontSize: 12,
  fontWeight: 700,
  lineHeight: 1,
  textDecoration: "none",
  whiteSpace: "nowrap",
};

const desktopUtilityDividerStyle: CSSProperties = {
  width: 1,
  height: 22,
  flexShrink: 0,
  margin: "0 2px",
  background: "#d9e1d5",
};

const notificationBadgeStyle: CSSProperties = {
  position: "absolute",
  top: -5,
  right: -8,
  minWidth: 16,
  height: 16,
  borderRadius: 999,
  background: "#e85d3f",
  color: "#fff",
  fontSize: 10,
  lineHeight: "16px",
  textAlign: "center",
  fontWeight: 700,
  padding: "0 4px",
};

function getProfileLinkStyle(compact: boolean): CSSProperties {
  return {
    textDecoration: "none",
    color: "#1f2a1f",
    fontWeight: 700,
    whiteSpace: "nowrap",
    maxWidth: compact ? 120 : "clamp(68px, calc(100vw - 710px), 230px)",
    overflow: "hidden",
    textOverflow: "ellipsis",
  };
}


function adminLinkStyle(active: boolean): CSSProperties {
  return {
    textDecoration: "none",
    color: active ? "#1a1c1a" : "#4d6447",
    background: active ? "#dbe8d3" : "#eef5ea",
    border: "1px solid #d7e3cf",
    padding: "5px 9px",
    borderRadius: 999,
    fontSize: 13,
    fontWeight: 700,
    whiteSpace: "nowrap",
  };
}

const logoutButtonStyle: CSSProperties = {
  border: "none",
  background: "transparent",
  padding: 0,
  cursor: "pointer",
  color: "#c23a2b",
  fontSize: 13,
  whiteSpace: "nowrap",
};

function getGuestAreaStyle(compact: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 10,
    fontSize: 14,
    whiteSpace: "nowrap",
    justifyContent: compact ? "flex-start" : "flex-end",
  };
}

const loginLinkStyle: CSSProperties = {
  textDecoration: "none",
  color: "#40583a",
  fontWeight: 700,
};

const registerLinkStyle: CSSProperties = {
  textDecoration: "none",
  color: "#fff",
  background: "#4f7b45",
  padding: "8px 14px",
  borderRadius: 999,
  fontWeight: 700,
};
