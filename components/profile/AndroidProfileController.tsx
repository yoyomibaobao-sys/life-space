"use client";
import SiteNotices from "@/components/SiteNotices";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import MobileProfileView from "@/components/profile/MobileProfileView";
import PaymentOrderHistory from "@/components/profile/PaymentOrderHistory";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import RecordPhotoQualityPreference from "@/components/profile/RecordPhotoQualityPreference";
import {
  androidProfileIdentityAvatarFallbackStyle,
  androidProfileIdentityAvatarStyle,
  androidProfileIdentityUsernameStyle,
  androidProfileIdentityEmailStyle,
  mobileProfileNavigation,
  profileIdentityAvatarColumnStyle,
  profileIdentityDetailsStyle,
  profileIdentityInlineControlStyle,
  profileIdentityLocationButtonStyle,
  profileIdentityLocationRowStyle,
  profileIdentityMemberNumberStyle,
  profileIdentityMembershipStyle,
} from "@/components/profile/MobileProfilePresentation";
import type { MobileProfileModule } from "@/components/profile/MobileProfilePresentation";
import InternalLink from "@/components/navigation/InternalLink";
import UiIcon from "@/components/ui/UiIcon";
import { buildLocationTextFromFields, buildRegionDisplay, getCountryName, getLocalizedCountryOptions, getRegionOptions, hasPresetRegions } from "@/lib/region-shared";
import { loadAndroidProfileLive } from "@/lib/android-profile-controller";
import type { OfflineProfileSnapshot } from "@/lib/android-offline-profile";
import { formatAccountNumber } from "@/lib/account-number";
import { formatStorage } from "@/lib/user-profile-shared";
import { formatMembershipDate, getMembershipEndDate, getUserTypeLabel, hasActivePlus } from "@/lib/membership";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { supabase } from "@/lib/supabase";
import { Browser } from "@capacitor/browser";
import { cloudExportRequest, estimateAndroidCloudExport, saveAndroidCloudExport } from "@/lib/android-cloud-export";

type Live = Awaited<ReturnType<typeof loadAndroidProfileLive>>;

export default function AndroidProfileController({ snapshot, online, signedIn, offlineStatus = false, onBack, onLogout, onLogin, onProfileSaved, localSpaceVisible, onLocalSpaceVisibilityChange, initialModule, exitSave }: {
  exitSave?: { current: (() => Promise<boolean>) | null };
  snapshot: OfflineProfileSnapshot;
  online: boolean;
  offlineStatus?: boolean;
  signedIn: boolean;
  onBack: () => void;
  onLogout?: () => void;
  onLogin?: () => void;
  onProfileSaved?: () => void;
  localSpaceVisible?: boolean;
  onLocalSpaceVisibilityChange?: (visible: boolean) => void;
  initialModule?: MobileProfileModule;
}) {
  const { language, t } = useLanguage();
  const [loaded, setLive] = useState<Live | null>(null);
  const [paymentRefreshVersion, setPaymentRefreshVersion] = useState(0);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const live = snapshot.userId ? loaded : null;
  const [error, setError] = useState("");
  const [module, setModule] = useState<MobileProfileModule | null>(initialModule || null);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");
  const [exportConfirmation, setExportConfirmation] = useState<{ ownerId: string; question: string; timeZone: string; revision: number } | null>(null);
  const exportScope = useRef({ ownerId: snapshot.userId, online, signedIn, module, revision: 0 });
  if (exportScope.current.ownerId !== snapshot.userId || exportScope.current.online !== online ||
      exportScope.current.signedIn !== signedIn || exportScope.current.module !== module) {
    exportScope.current = { ownerId: snapshot.userId, online, signedIn, module, revision: exportScope.current.revision + 1 };
  }
  useEffect(() => { setExportConfirmation(null); }, [snapshot.userId, online, signedIn, module]);
  useEffect(() => () => { exportScope.current.revision += 1; }, []);
  const currentExport = (ownerId: string, revision: number) => {
    const scope = exportScope.current;
    return scope.ownerId === ownerId && scope.revision === revision && scope.online && scope.signedIn && scope.module === "backup";
  };
  const [editingProfile, setEditingProfile] = useState<"username" | "country" | "region" | "city" | null>(null);
  const cancelBlurSaveRef = useRef(false);
  const [name, setName] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [countryName, setCountryName] = useState("");
  const [regionName, setRegionName] = useState("");
  const [cityName, setCityName] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const pendingSave = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    if (!exitSave || !editingProfile) return;
    exitSave.current = saveProfile;
    return () => { exitSave.current = null; };
  });
  useEffect(() => {
    if (!online || !snapshot.userId) { setLive(null); return; }
    let active = true;
    setError("");
    setPaymentLoading(true);
    void loadAndroidProfileLive(snapshot.userId).then((data) => {
      if (active) setLive(data);
    }).catch((cause) => {
      if (active) setError(language === "zh" ? "操作未确认，请刷新查看后再试。" : "Operation unconfirmed. Refresh before trying again.");
    }).finally(()=>{if(active)setPaymentLoading(false)});
    return () => { active = false; };
  }, [online, snapshot.userId, paymentRefreshVersion]);

  const membership = snapshot.userId ? live?.membership || snapshot.membership : null;
  const profile = snapshot.userId ? live?.profile : null;
  const modules = mobileProfileNavigation({
    language, native: true, signedIn, admin: Boolean(live?.isAdmin), includeWebActivity: signedIn,
    legalLabel: t.profile.legal_rules_nav,
    feedbackLabel: t.feedback_and_contact,
    trashLabel: t.profile.modules.trash,
    adminSupportLabel: t.support_admin_title,
  });
  const storageUsed = Number(profile?.storage_used ?? snapshot.storageUsed ?? 0);
  const storageLimit = Number(membership?.storage_limit_bytes ?? profile?.storage_limit ?? snapshot.storageLimit ?? 0);
  const userType = getUserTypeLabel({ signedIn: Boolean(snapshot.userId), membership,
    loading: false, failed: Boolean(error) }, language);
  const needNetwork = language === "zh" ? "需要联网。" : "A network connection is required.";
  const accountNumber = formatAccountNumber(profile?.account_number || snapshot.accountNumber);
  const membershipEndDate = getMembershipEndDate(membership);
  const hasMembershipTerm = Boolean(
    membershipEndDate && membership && ["trial", "basic", "large"].includes(String(membership.plan)),
  );
  const membershipLine = hasMembershipTerm
    ? (language === "zh"
      ? `${userType} · ${formatMembershipDate(membershipEndDate, language)}${membership?.can_create_content === true ? " 到期" : " 已到期"}`
      : `${userType} · ${membership?.can_create_content === true ? "Valid until" : "Ended"} ${formatMembershipDate(membershipEndDate, language)}`)
    : userType;

  const locationParts = {
    countryCode: profile ? profile.country_code || "" : snapshot.countryCode,
    countryName: profile ? profile.country_name || "" : snapshot.countryName,
    regionName: profile ? profile.region_name || "" : snapshot.regionName,
    cityName: profile ? profile.city_name || "" : snapshot.cityName,
    location: profile?.location || snapshot.location,
  };
  function startEditing(field: "username" | "country" | "region" | "city") {
    if (!online || !live) return;
    if (editingProfile) {
      if (editingProfile !== field) void saveProfile().then(ok => { if (ok) setEditingProfile(field); });
      return;
    }
    cancelBlurSaveRef.current = false;
    setName(profile?.username || "");
    setCountryCode(locationParts.countryCode || "");
    setCountryName(locationParts.countryName || "");
    setRegionName(locationParts.regionName || "");
    setCityName(locationParts.cityName || "");
    setEditingProfile(field);
  }
  function cancelInlineEdit() {
    cancelBlurSaveRef.current = true;
    setEditingProfile(null);
  }
  function finishInlineEdit(event: React.FocusEvent<HTMLElement>) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    if (cancelBlurSaveRef.current) { cancelBlurSaveRef.current = false; return; }
    void saveProfile();
  }
  function fieldKeys(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") { event.preventDefault(); cancelInlineEdit(); }
    else if (event.key === "Enter" && !(event.target instanceof HTMLSelectElement)) { event.currentTarget.blur(); }
  }
  function saveProfile(): Promise<boolean> {
    if (pendingSave.current) return pendingSave.current;
    pendingSave.current = persistEdit().finally(() => { pendingSave.current = null; });
    return pendingSave.current;
  }
  async function persistEdit(): Promise<boolean> {
    if (!editingProfile || cancelBlurSaveRef.current) return true;
    if (!online || !snapshot.userId || !live) { setError(needNetwork); return false; }
    const mode = editingProfile;
    const nextName = name.trim();
    const unchanged = mode === "username" ? nextName === (profile?.username || "")
      : mode === "country" ? countryCode === (locationParts.countryCode || "") &&
        (countryCode !== "OTHER" || countryName.trim() === locationParts.countryName)
      : mode === "region" ? regionName.trim() === (locationParts.regionName || "")
      : cityName.trim() === (locationParts.cityName || "");
    if (unchanged) { setEditingProfile(null); return true; }
    if (mode === "username" && nextName.length < 2) { setError(t.profile.username_too_short); return false; }
    if (mode === "country" && countryCode === "OTHER" && !countryName.trim()) { setError(t.profile.custom_country_required); return false; }
    setSavingProfile(true);
    setError("");
    try {
      const safeCountry = countryCode === "OTHER" ? countryName.trim() : getCountryName(countryCode, countryName, language);
      const fields = { countryCode, countryName: safeCountry, regionName: regionName.trim(), cityName: cityName.trim() };
      // Save the edited field only; independent address levels must not overwrite each other.
      const patch = mode === "username"
        ? { username: nextName }
        : mode === "country"
          ? { country_code: countryCode || null, country_name: safeCountry || null, location: buildLocationTextFromFields(fields, language) || null }
          : mode === "region"
            ? { region_name: fields.regionName || null, location: buildLocationTextFromFields(fields, language) || null }
            : { city_name: fields.cityName || null, location: buildLocationTextFromFields(fields, language) || null };
      const result = await supabase.from("profiles").update(patch).eq("id", snapshot.userId).select("id").single();
      if (result.error) throw result.error;
      setLive(current => current && current.profile ? { ...current, profile: { ...current.profile, ...patch } } : current);
      onProfileSaved?.();
      setEditingProfile((current) => current === mode ? null : current);
      return true;
    } catch {
      setError(language === "zh" ? "资料未保存，请检查网络后重试。" : "Changes not saved. Check your connection and try again.");
      return false;
    }
    finally { setSavingProfile(false); }
  }

  async function uploadAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !online || !snapshot.userId || !live) return;
    if (!file.type.startsWith("image/") || file.size > 3 * 1024 * 1024) {
      setError(file.size > 3 * 1024 * 1024 ? t.profile.avatar_size_limit : t.profile.image_required);
      return;
    }
    setUploading(true);
    setError("");
    try {
      const extension = file.name.split(".").pop() || "jpg";
      const path = `${snapshot.userId}/${Date.now()}.${extension}`;
      const upload = await supabase.storage.from("avatars").upload(path, file, { cacheControl: "3600", upsert: true });
      if (upload.error) throw upload.error;
      const url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      const update = await supabase.from("profiles").update({ avatar_url: url }).eq("id", snapshot.userId);
      if (update.error) throw update.error;
      setLive(await loadAndroidProfileLive(snapshot.userId));
      onProfileSaved?.();
    } catch (cause) { setError(language === "zh" ? "操作未确认，请刷新查看后再试。" : "Operation unconfirmed. Refresh before trying again."); }
    finally { setUploading(false); event.target.value = ""; }
  }

  async function exportCloudZip() {
    if (!online || !signedIn || !snapshot.userId || exporting || exportConfirmation) return;
    const ownerId = snapshot.userId;
    const revision = exportScope.current.revision;
    setExporting(true);
    setExportStatus("");
    try {
      const identity = await supabase.auth.getUser();
      const session = await supabase.auth.getSession();
      if (!currentExport(ownerId, revision) || identity.error || identity.data.user?.id !== ownerId ||
          session.error || session.data.session?.user.id !== ownerId || !session.data.session.access_token) {
        throw new Error(language === "zh" ? "请重新登录后再导出。" : "Sign in again to export.");
      }
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const request = cloudExportRequest(session.data.session.access_token, timeZone);
      const estimate = await estimateAndroidCloudExport(request);
      const size = formatStorage(estimate.sizeBytes);
      const question = language === "zh"
        ? `导出本人全部云项目：${estimate.projects} 个项目、${estimate.records} 条记录、${estimate.media} 个媒体文件（预计 ${size}）。继续保存 ZIP？`
        : `Export all your cloud projects: ${estimate.projects} projects, ${estimate.records} records and ${estimate.media} media files (about ${size}). Save the ZIP?`;
      if (currentExport(ownerId, revision)) setExportConfirmation({ ownerId, question, timeZone, revision });
    } catch (cause) {
      if (!currentExport(ownerId, revision)) return;
      const unavailable = cause instanceof Error &&
        ["matching_export_service_required", "qa_export_to_production_rejected"].includes(cause.message);
      setExportStatus(unavailable
        ? (language === "zh" ? "此测试环境尚未配置匹配的云端导出服务。" : "This build has no matching cloud export service.")
        : (language === "zh" ? "导出失败，请检查网络、登录状态及保存空间后重试。" : "Export failed. Check your connection, session and available storage."));
    } finally {
      setExporting(false);
    }
  }

  async function confirmCloudExport() {
    const target = exportConfirmation;
    setExportConfirmation(null);
    if (!target || exporting || !currentExport(target.ownerId, target.revision)) return;
    setExporting(true);
    setExportStatus("");
    try {
      // Never reuse a token acquired before the user confirmed the export.
      const identity = await supabase.auth.getUser();
      const session = await supabase.auth.getSession();
      if (!currentExport(target.ownerId, target.revision) || identity.error ||
          identity.data.user?.id !== target.ownerId || session.error ||
          session.data.session?.user.id !== target.ownerId || !session.data.session.access_token) {
        throw new Error(language === "zh" ? "请重新登录后再导出。" : "Sign in again to export.");
      }
      setExportStatus(language === "zh" ? "正在生成和下载云端 ZIP…" : "Preparing and downloading cloud ZIP…");
      const saved = await saveAndroidCloudExport(cloudExportRequest(session.data.session.access_token, target.timeZone));
      if (currentExport(target.ownerId, target.revision)) {
        setExportStatus(saved.cancelled ? "" : (language === "zh" ? "ZIP 已保存到所选位置。" : "ZIP saved to the selected location."));
      }
    } catch {
      if (currentExport(target.ownerId, target.revision)) {
        setExportStatus(language === "zh" ? "导出失败，请检查网络、登录状态及保存空间后重试。" : "Export failed. Check your connection, session and available storage.");
      }
    } finally {
      setExporting(false);
    }
  }

  const countryDisplay = getCountryName(locationParts.countryCode, locationParts.countryName, language);
  const locationDisplayParts = [countryDisplay, locationParts.regionName, locationParts.cityName]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  const locationDisplay = locationDisplayParts.length
    ? locationDisplayParts.join(" · ")
    : buildRegionDisplay(locationParts, language);

  return <><MobileProfileView
    email={snapshot.email} avatarUrl={profile?.avatar_url || snapshot.avatarUrl}
    username={profile?.username || snapshot.username || t.profile.unset_username}
    accountNumber={accountNumber}
    followerCount={live?.stats.followerCount}
    helpfulCount={live ? String(live.stats.receivedFlowerCount) : "—"}
    userType={userType}
    membershipLine={membershipLine}
    androidIdentityLayout
    storageText={storageLimit != null ? `${formatStorage(storageUsed)} / ${formatStorage(storageLimit)}` : "—"}
    offlineStatus={offlineStatus}

    identityTop={<>
      <label
        style={{ ...profileIdentityAvatarColumnStyle, cursor: online && live ? "pointer" : "default" }}
        title={online && live ? (uploading ? t.profile.uploading : t.profile.change_avatar) : undefined}
      >
        {profile?.avatar_url || snapshot.avatarUrl
          ? <img src={profile?.avatar_url || snapshot.avatarUrl || ""} alt="" style={androidProfileIdentityAvatarStyle} />
          : <span style={androidProfileIdentityAvatarFallbackStyle}><UiIcon name="sprout" size={24} /></span>}
        {uploading ? <span style={profileIdentityMemberNumberStyle}>{t.profile.uploading}</span> : null}
        {online && live ? <input type="file" accept="image/*" hidden disabled={uploading} onChange={(event) => void uploadAvatar(event)} /> : null}
      </label>
      <div style={profileIdentityDetailsStyle}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:6,minWidth:0}}>
        {editingProfile === "username" ? (
          <input
            aria-label={t.profile.username}
            value={name}
            maxLength={60}
            autoFocus
            disabled={savingProfile}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => void saveProfile()}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") { event.preventDefault(); cancelInlineEdit(); }
            }}
            style={{ ...profileIdentityInlineControlStyle, minWidth:0, height: 30, minHeight: 30, flex: "1 1 0", fontSize: 16, fontWeight: 800 }}
          />
        ) : (
          <button
            type="button"
            disabled={!online || !live}
            data-profile-name
            onClick={() => startEditing("username")}
            style={{ ...androidProfileIdentityUsernameStyle, minWidth:0, border: 0, padding: 0, background: "transparent", textAlign: "left", cursor: online && live ? "text" : "default" }}
          >
            {profile?.username || snapshot.username || t.profile.unset_username}
          </button>
        )}
        {signedIn && membership && !hasActivePlus(membership) && !live?.isAdmin ? <InternalLink href="/membership/payment" style={{color:"#416c3a",fontSize:14,fontWeight:650,whiteSpace:"nowrap",flexShrink:0}}>{language === "zh" ? "升级 Plus" : "Upgrade to Plus"}</InternalLink> : null}
        </div>
        <div style={profileIdentityMembershipStyle}>{membershipLine}</div>
      </div>
    </>}
    identityAfterStats={(
      <>
      {snapshot.email ? <div style={{ ...androidProfileIdentityEmailStyle, marginTop: 5, fontSize: 12 }} title={snapshot.email}>{snapshot.email}</div> : null}
      <div style={{ ...profileIdentityLocationRowStyle, gap: 4 }} data-android-profile-inline-location="true">
        <span onBlur={finishInlineEdit} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
          {editingProfile === "country" ? (
            <>
              <select aria-label={t.profile.country_region} autoFocus value={countryCode} disabled={savingProfile}
                onChange={(event) => setCountryCode(event.target.value)}
                onKeyDown={fieldKeys} style={profileIdentityInlineControlStyle}>
                <option value="">{t.profile.select}</option>
                {getLocalizedCountryOptions(language).map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
              </select>
              {countryCode === "OTHER" ? <input aria-label={t.profile.custom_country_region}
                value={countryName} disabled={savingProfile} onChange={(event) => setCountryName(event.target.value)}
                onKeyDown={fieldKeys} style={profileIdentityInlineControlStyle} /> : null}
            </>
          ) : <button type="button" disabled={!online || !live} onClick={() => startEditing("country")}
            aria-label={t.profile.country_region} style={{ ...profileIdentityLocationButtonStyle, cursor: online && live ? "text" : "default" }}>
              {countryDisplay || (language === "en" ? "Country" : t.profile.country_region)}
            </button>}
        </span>
        <span aria-hidden="true">·</span>
        <span onBlur={finishInlineEdit} style={{ display: "inline-flex", alignItems: "center" }}>
          {editingProfile === "region" ? (hasPresetRegions(countryCode) ? (
            <select aria-label={t.profile.region} autoFocus value={regionName} disabled={savingProfile}
              onChange={(event) => setRegionName(event.target.value)} onKeyDown={fieldKeys}
              style={profileIdentityInlineControlStyle}>
              <option value="">{t.profile.select}</option>
              {regionName && !getRegionOptions(countryCode, language).some((option) => option.value === regionName)
                ? <option value={regionName}>{regionName}</option> : null}
              {getRegionOptions(countryCode, language).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          ) : <input aria-label={t.profile.region} autoFocus value={regionName} disabled={savingProfile}
              onChange={(event) => setRegionName(event.target.value)} onKeyDown={fieldKeys}
              style={profileIdentityInlineControlStyle} />) :
            <button type="button" disabled={!online || !live} onClick={() => startEditing("region")}
              aria-label={t.profile.region} style={{ ...profileIdentityLocationButtonStyle, cursor: online && live ? "text" : "default" }}>
              {locationParts.regionName || (language === "zh" ? "省/州" : "Region")}
            </button>}
        </span>
        <span aria-hidden="true">·</span>
        <span onBlur={finishInlineEdit} style={{ display: "inline-flex", alignItems: "center" }}>
          {editingProfile === "city" ? <input aria-label={t.profile.city} autoFocus value={cityName}
              disabled={savingProfile} onChange={(event) => setCityName(event.target.value)}
              onKeyDown={fieldKeys} style={profileIdentityInlineControlStyle} /> :
            <button type="button" disabled={!online || !live} onClick={() => startEditing("city")}
              aria-label={t.profile.city} style={{ ...profileIdentityLocationButtonStyle, cursor: online && live ? "text" : "default" }}>
              {locationParts.cityName || t.profile.city}
            </button>}
        </span>
        {!online && snapshot.userId ? <span>{language === "zh" ? "联网后编辑资料" : "Connect to edit your profile"}</span> : null}
      </div>
      </>
    )}

    error={error ? <p role="alert">{error}</p> : null}
    preferencesExtra={<>
      {snapshot.userId && hasActivePlus(membership) ? <RecordPhotoQualityPreference ownerId={snapshot.userId} language={language} grouped /> : null}
      {onLocalSpaceVisibilityChange ? (
      <div style={localSpacePreferenceRowStyle}>
        <span>{language === "zh" ? "启用本地空间" : "Enable local space"}</span>
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(localSpaceVisible)}
          aria-label={language === "zh" ? "启用本地空间" : "Enable local space"}
          onClick={() => onLocalSpaceVisibilityChange(!localSpaceVisible)}
          style={localSpaceToggleStyle(Boolean(localSpaceVisible))}
        >
          <span style={localSpaceToggleThumbStyle(Boolean(localSpaceVisible))} />
        </button>
      </div>
    ) : null}
    </>}
    modules={membership && hasActivePlus(membership) ? modules.map(item => item.href === "/membership/payment"
      ? { ...item, label: language === "zh" ? "续费 Plus 会员" : "Renew Plus membership" } : item) : modules} activeModule={module}
    paymentRefresh={online && signedIn ? () => setPaymentRefreshVersion(v=>v+1) : undefined}
    paymentLoading={paymentLoading}
    onModuleChange={(next) => setModule((current) => current === next ? null : next)}
    onBack={onBack} onLogout={snapshot.userId ? onLogout : undefined}
    onLogin={!snapshot.userId && online ? onLogin : undefined}
  >
    {module === "notices" && online && signedIn && live?.isAdmin && <SiteNotices key={snapshot.userId} manage />}
    {module === "payment" ? (
      online && live ? <div data-android-profile-payments="true"><PaymentOrderHistory rows={live.payments} ownerId={snapshot.userId || ""}/></div> : <p>{needNetwork}</p>
    ) : null}
    {module === "backup" ? <div><p>{language === "zh" ? "云端 ZIP 包含本人全部可访问的云项目、记录与媒体；本地 SAF 资料需另行备份。" : "The cloud ZIP includes all accessible cloud projects, records and media. Back up the local SAF folder separately."}</p>
      {online && signedIn ? <button type="button" disabled={exporting} onClick={() => void exportCloudZip()}>{exporting ? (language === "zh" ? "正在导出…" : "Exporting…") : (language === "zh" ? "导出全部云项目 ZIP" : "Export all cloud projects as ZIP")}</button> : <p>{online ? (language === "zh" ? "登录后导出云端资料。" : "Sign in to export cloud data.") : needNetwork}</p>}
      {exportStatus ? <p role="status">{exportStatus}</p> : null}</div> : null}
    {module === "account" ? <div><p>{language === "zh" ? "退出登录不会删除本机未同步内容。" : "Sign out keeps unsynced local content."}</p>
      {online ? <div style={{ display: "grid", gap: 10 }}>
        <button type="button" style={accountDeleteButtonStyle} onClick={() => void Browser.open({ url: "https://life-space.uk/profile#profile-module-account" })}>{t.profile.delete_account}</button>
      </div> : <p>{needNetwork}</p>}</div> : null}
  </MobileProfileView>
    <AppConfirmDialog
      open={Boolean(exportConfirmation && !exporting && currentExport(exportConfirmation.ownerId, exportConfirmation.revision))}
      title={language === "zh" ? "导出云端资料" : "Export cloud data"}
      message={exportConfirmation?.question}
      cancelLabel={t.cancel}
      confirmLabel={language === "zh" ? "保存 ZIP" : "Save ZIP"}
      onCancel={() => setExportConfirmation(null)}
      onConfirm={() => void confirmCloudExport()}
    />
  </>;
}

const localSpacePreferenceRowStyle: CSSProperties = {
  minHeight: 50,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  padding: "0 12px",
  color: "#334c32",
  fontSize: 15,
  fontWeight: 800,
};

const accountDeleteButtonStyle: CSSProperties = {
  minHeight: 42,
  border: "1px solid #e4cbc7",
  borderRadius: 12,
  background: "#fff7f5",
  color: "#a34f48",
  fontSize: 14,
  fontWeight: 800,
};

function localSpaceToggleStyle(active: boolean): CSSProperties {
  return {
    position: "relative",
    width: 48,
    height: 28,
    flex: "0 0 48px",
    padding: 0,
    border: "1px solid #cad8c6",
    borderRadius: 999,
    background: active ? "#56854e" : "#e8eee5",
    cursor: "pointer",
  };
}

function localSpaceToggleThumbStyle(active: boolean): CSSProperties {
  return {
    position: "absolute",
    top: 3,
    left: active ? 23 : 3,
    width: 20,
    height: 20,
    borderRadius: 999,
    background: "#fff",
    boxShadow: "0 1px 4px rgba(31, 46, 30, .25)",
    transition: "left 160ms ease",
  };
}
