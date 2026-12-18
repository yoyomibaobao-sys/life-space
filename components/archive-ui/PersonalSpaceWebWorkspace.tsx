"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import PersonalSpaceMobileIdentity, { personalSpaceCreateProjectStyle } from "@/components/archive-ui/PersonalSpaceMobileIdentity";
import PersonalSpaceSectionNav, { personalSpaceDesktopCreateProjectStyle } from "@/components/archive-ui/PersonalSpaceSectionNav";
import PersonalSpaceSearchInput from "@/components/archive-ui/PersonalSpaceSearchInput";
import MobileNotificationLink from "@/components/mobile/MobileNotificationLink";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { supabase } from "@/lib/supabase";
import { canCreateMembershipContent, getUserTypeLabel, normalizeMembershipRpcResult, type MyMembership } from "@/lib/membership";
import { formatStorage } from "@/lib/user-profile-shared";
import { buildLoginHref } from "@/lib/auth-return";

type Snapshot = {
  ownerId: string;
  profile: { username: string | null; avatar_url: string | null; storage_used: number | null; storage_limit: number | null } | null;
  membership: MyMembership | null;
  membershipFailed: boolean;
  projectCount: number;
  experienceCount: number;
  videoCount: number;
};

export default function PersonalSpaceWebWorkspace({active, children}: {
  active: "experience" | "videos";
  children: (controls: ReactNode, query: string) => ReactNode;
}) {
  const { language, t } = useLanguage();
  const [mobile, setMobile] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 759px)");
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    let alive = true, epoch = 0;
    async function load() {
      const request = ++epoch;
      const { data, error } = await supabase.auth.getUser();
      const owner = !error && data.user?.id;
      if (!alive || request !== epoch) return;
      if (!owner) { setSnapshot(null); return; }
      const [profile, membership, projects, experience, videos] = await Promise.all([
        supabase.from("profiles").select("username, avatar_url, storage_used, storage_limit").eq("id", owner).maybeSingle(),
        supabase.rpc("get_my_membership"),
        supabase.from("archives").select("id", { count: "exact", head: true }).eq("user_id", owner).is("trashed_at", null),
        supabase.from("experience_cards").select("id", { count: "exact", head: true }).eq("user_id", owner),
        supabase.from("video_cards").select("id", { count: "exact", head: true }).eq("user_id", owner),
      ]);
      if (!alive || request !== epoch) return;
      setSnapshot({
        ownerId: owner, profile: profile.error ? null : profile.data,
        membership: membership.error ? null : normalizeMembershipRpcResult(membership.data),
        membershipFailed: Boolean(membership.error),
        projectCount: projects.count || 0, experienceCount: experience.count || 0, videoCount: videos.count || 0,
      });
    }
    const refresh = () => { if (alive) void load(); };
    refresh();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      epoch++;
      setSnapshot(current => current?.ownerId === session?.user.id ? current : null);
      window.setTimeout(refresh, 0);
    });
    window.addEventListener("lifespace-personal-cards-changed", refresh);
    return () => { alive = false; epoch++; subscription.unsubscribe(); window.removeEventListener("lifespace-personal-cards-changed", refresh); };
  }, []);
  const username = snapshot?.profile?.username || t.nav.username_unset;
  const total = Math.max(0, Number(snapshot?.membership?.storage_limit_bytes || snapshot?.profile?.storage_limit || 0));
  const createProjectHref = !snapshot
    ? buildLoginHref("/archive")
    : canCreateMembershipContent(snapshot.membership)
      ? "/archive/new"
      : "/membership";
  const identity = mobile ? <div className="ls-sticky-workspace-header"><PersonalSpaceMobileIdentity
    avatarUrl={snapshot?.profile?.avatar_url} username={username} language={language}
    membershipLabel={getUserTypeLabel({signedIn: !!snapshot, membership: snapshot?.membership || null, loading: !snapshot, failed: !!snapshot?.membershipFailed}, language)}
    storageUsagePercent={total > 0 ? Math.min(100, Number(snapshot?.profile?.storage_used || 0) * 100 / total) : 0}
    storageTotalLabel={total > 0 ? formatStorage(total) : "—"} profileHref="/profile"
    notificationSlot={<><MobileNotificationLink /><Link href={!snapshot ? buildLoginHref("/archive") : canCreateMembershipContent(snapshot.membership) ? "/archive/new" : "/membership"} style={personalSpaceCreateProjectStyle}>+{t.nav.project}</Link></>}
  /></div> : null;
  const controls = <>{identity}<PersonalSpaceSectionNav active={active} language={language}
    projectCount={snapshot?.projectCount} experienceCount={snapshot?.experienceCount} videoCount={snapshot?.videoCount}
    onSearch={() => { setSearchOpen(!searchOpen); if (searchOpen) setQuery(""); }} searchExpanded={searchOpen}
    createProjectSlot={!mobile ? <Link href={createProjectHref} style={personalSpaceDesktopCreateProjectStyle}>{language === "zh" ? "新建项目" : "New project"}</Link> : undefined}
    />{searchOpen && <PersonalSpaceSearchInput isWeb section={active} language={language} value={query} onChange={setQuery} />}</>;
  return <main data-desktop-collection="" style={{padding: mobile ? "8px 8px 24px" : "10px 16px 32px", maxWidth:1240, margin:"0 auto"}}>
    {children(controls, query)}
  </main>;
}
