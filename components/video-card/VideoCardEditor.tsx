"use client";

import UiIcon from "@/components/ui/UiIcon";
import Link from "@/components/navigation/InternalLink";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { showToast } from "@/components/Toast";
import {
  createVideoCard,
  getVideoCardErrorText,
  normalizeSupportedVideoUrl,
  updateVideoCard,
  type VideoCardSourceType,
  type VideoCardVisibility,
} from "@/lib/video-cards";
import { hasActivePlus, normalizeMembershipRpcResult } from "@/lib/membership";
import { supabase } from "@/lib/supabase";
import { buildLoginHref } from "@/lib/auth-return";
import { useLanguage } from "@/lib/i18n/useLanguage";

type VideoCardEditorProps = {
  cardId?: string;
};

const shellStyle = {
  width: "min(100% - 32px, 720px)",
  margin: "0 auto",
  padding: "24px 0 64px",
} as const;

const panelStyle = {
  display: "grid",
  gap: 18,
  padding: 22,
  border: "1px solid var(--border)",
  borderRadius: 18,
  background: "var(--surface)",
} as const;

const fieldStyle = {
  display: "grid",
  gap: 8,
  fontSize: 14,
  fontWeight: 600,
} as const;

const inputStyle = {
  width: "100%",
  minHeight: 44,
  padding: "10px 12px",
  border: "1px solid var(--border)",
  borderRadius: 10,
  background: "var(--surface)",
  color: "var(--foreground)",
  font: "inherit",
} as const;

export function VideoCardEditorContent({ cardId, onSaved, onRequireLogin }: VideoCardEditorProps & { onSaved: () => void; onRequireLogin: () => void }) {
  const { language } = useLanguage();
  const english = language === "en";
  const [userId, setUserId] = useState<string | null>(null);
  const [isPlus, setIsPlus] = useState(false);
  const [membershipReady, setMembershipReady] = useState(false);
  const [title, setTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [description, setDescription] = useState("");
  const [sourceType, setSourceType] = useState<VideoCardSourceType>("original");
  const [sourceCredit, setSourceCredit] = useState("");
  const [visibility, setVisibility] = useState<VideoCardVisibility>("private");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setIsPlus(false);
      setMembershipReady(false);
      setUserId(null);
      setErrorText("");
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        if (active) onRequireLogin();
        return;
      }
      const user = authData.user;
      if (!active) return;
      setUserId(user.id);
      const { data: membershipData, error: membershipError } = await supabase.rpc("get_my_membership");
      if (!active) return;
      const membership = normalizeMembershipRpcResult(membershipData);
      const allowed = !membershipError && membership?.user_id === user.id && hasActivePlus(membership);
      setIsPlus(allowed);
      setMembershipReady(true);
      if (membershipError || !membership) {
        setErrorText(english ? "Membership status is temporarily unavailable." : "暂时无法读取会员状态，请稍后重试。");
      }
      if (!allowed) { setLoading(false); return; }

      if (cardId) {
        const { data, error } = await supabase
          .from("video_cards")
          .select("id,user_id,title,video_url,description,source_type,source_credit,visibility")
          .eq("id", cardId)
          .eq("user_id", user.id)
          .maybeSingle();
        if (!active) return;
        if (error || !data) {
          setErrorText(english ? "This media item is unavailable." : "找不到这条媒体，或你没有编辑权限。");
        } else {
          setTitle(data.title || "");
          setVideoUrl(data.video_url || "");
          setDescription(data.description || "");
          setSourceType(data.source_type === "quoted" ? "quoted" : "original");
          setSourceCredit(data.source_credit || "");
          setVisibility(data.visibility === "public" ? "public" : "private");
        }
        setLoading(false);
        return;
      }

      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [cardId, english, onRequireLogin]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !isPlus || !membershipReady || saving) return;
    const normalizedUrl = normalizeSupportedVideoUrl(videoUrl);
    if (!normalizedUrl) {
      setErrorText(english ? "Use a valid YouTube or Bilibili link." : "请填写有效的 YouTube 或哔哩哔哩视频链接。");
      return;
    }
    if (!title.trim() || title.trim().length > 120) {
      setErrorText(english ? "Enter a title (up to 120 characters)." : "请填写视频标题，最多 120 个字。");
      return;
    }
    if (description.length > 500) {
      setErrorText(english ? "The description is limited to 500 characters." : "简介最多 500 个字。");
      return;
    }
    setSaving(true);
    setErrorText("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      const { data: membershipData, error: membershipError } = await supabase.rpc("get_my_membership");
      const membership = normalizeMembershipRpcResult(membershipData);
      if (authError || authData.user?.id !== userId || membershipError || membership?.user_id !== userId || !hasActivePlus(membership)) {
        setIsPlus(false);
        throw new Error("video_card_plus_required");
      }
      if (cardId) {
        await updateVideoCard({
          id: cardId,
          userId,
          title,
          videoUrl: normalizedUrl,
          description,
          sourceType,
          sourceCredit,
          visibility,
        });
      } else {
        if (!isPlus) throw new Error("video_card_plus_required");
        await createVideoCard({ title, videoUrl: normalizedUrl, description, sourceType, sourceCredit, visibility });
      }
      showToast(english ? "Media item saved." : "媒体条目已保存。");
      onSaved();
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
    } finally {
      setSaving(false);
    }
  }

  const copy = {
    title: english ? (cardId ? "Edit media" : "Add media") : (cardId ? "编辑媒体" : "添加媒体"),
    name: english ? "Title" : "标题",
    url: english ? "YouTube / Bilibili link" : "YouTube / 哔哩哔哩链接",
    description: english ? "Description (optional)" : "简介（选填）",
    source: english ? "Source" : "内容来源",
    original: english ? "Original" : "原创",
    quoted: english ? "Quoted" : "引用",
    credit: english ? "Source / attribution (optional)" : "引用来源（选填）",
    visibility: english ? "Visibility" : "可见范围",
    private: english ? "Private" : "私密",
    public: english ? "Public · everyone" : "公开 · 所有人可见",
    save: english ? "Save media item" : "保存媒体条目",
    saving: english ? "Saving…" : "保存中…",
    cancel: english ? "Cancel" : "取消",
    plusRequired: english ? "Only Plus members can create or edit media items." : "媒体条目仅限 Plus 会员创建或编辑。",
    plusHint: english ? "You can still view public media items with a Free account." : "Free 用户仍可浏览公开媒体条目。",
    plusLink: english ? "View Plus membership" : "查看 Plus 会员",
    externalOnly: english
      ? "Only external links are saved. Videos are not uploaded, hosted or downloaded."
      : "仅保存外部链接，不上传、托管或下载视频。",
    back: english ? "Back to media items" : "返回媒体库",
  };

  if (loading || !membershipReady) {
    return <main style={shellStyle}><p>{english ? "Loading…" : "加载中…"}</p></main>;
  }

  if (!isPlus) {
    return (
      <main style={shellStyle}>
        <p><Link href="/video-cards">{copy.back}</Link></p>
        <section style={panelStyle}>
          <h1 style={{ margin: 0, fontSize: 24 }}>{copy.plusRequired}</h1>
          <p style={{ margin: 0, color: "var(--muted)" }}>{copy.plusHint}</p>
          {errorText ? <p role="alert" style={{ color: "var(--danger)" }}>{errorText}</p> : null}
          <Link className="primary-button" href="/membership">{copy.plusLink}</Link>
        </section>
      </main>
    );
  }

  return (
    <main data-media-editor style={shellStyle}>
      <p data-media-back style={{ margin: "0 0 16px" }}><Link href="/video-cards" aria-label={copy.back}><span>{copy.back}</span><i hidden><UiIcon name="arrow-left" size={18} /></i></Link><strong hidden>{copy.title}</strong></p>
      <form onSubmit={submit} style={panelStyle}>
        <h1 style={{ margin: 0, fontSize: 24 }}>{copy.title}</h1>
        {!cardId && <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>{copy.externalOnly}</p>}

        <label style={fieldStyle}>
          {copy.name}
          <input style={inputStyle} value={title} onChange={(event) => setTitle(event.target.value)}
            maxLength={120} required placeholder={english ? "Video title" : "输入视频标题"} />
        </label>

        <label style={fieldStyle}>
          {copy.url}
          <input style={inputStyle} type="text" inputMode="url" value={videoUrl}
            onChange={(event) => setVideoUrl(event.target.value)} maxLength={2048} required
            placeholder="https://www.youtube.com/…  /  https://www.bilibili.com/…" />
        </label>

        <label style={fieldStyle}>
          {copy.description}
          <textarea style={{ ...inputStyle, minHeight: 104, resize: "vertical" }}
            value={description} onChange={(event) => setDescription(event.target.value)}
            maxLength={500} rows={4} />
        </label>

        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
          <legend style={fieldStyle}>{copy.source}</legend>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {(["original", "quoted"] as const).map((value) => (
              <label key={value} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input type="radio" name="video-source" checked={sourceType === value}
                  onChange={() => setSourceType(value)} />
                {value === "original" ? copy.original : copy.quoted}
              </label>
            ))}
          </div>
        </fieldset>

        {sourceType === "quoted" ? (
          <label style={fieldStyle}>
            {copy.credit}
            <input style={inputStyle} value={sourceCredit}
              onChange={(event) => setSourceCredit(event.target.value)}
              maxLength={200} placeholder={english ? "Creator / source / original link" : "作者、出处或原始来源"} />
          </label>
        ) : null}

        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
          <legend style={fieldStyle}>{copy.visibility}</legend>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            {(["private", "public"] as const).map((value) => (
              <label key={value} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <input type="radio" name="video-visibility" checked={visibility === value}
                  onChange={() => setVisibility(value)} />
                {value === "private" ? copy.private : copy.public}
              </label>
            ))}
          </div>
        </fieldset>

        {errorText ? <p role="alert" style={{ margin: 0, color: "var(--danger)" }}>{errorText}</p> : null}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving ? copy.saving : copy.save}
          </button>
          <Link className="secondary-button" href="/video-cards">{copy.cancel}</Link>
        </div>
      </form>
    </main>
  );
}

export default function VideoCardEditor({ cardId }: VideoCardEditorProps) {
  const router = useRouter();
  const onRequireLogin = useCallback(() => router.replace(buildLoginHref(cardId ? `/video-cards/${cardId}/edit` : "/video-cards/new")), [cardId, router]);
  return <VideoCardEditorContent cardId={cardId} onRequireLogin={onRequireLogin} onSaved={() => router.push("/video-cards")} />;
}
