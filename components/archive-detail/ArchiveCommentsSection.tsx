"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import { supabase } from "@/lib/supabase";
import { showToast } from "@/components/Toast";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import {
  formatDateTime,
  smallActionButtonStyle,
} from "@/lib/archive-detail-utils";
import type {
  CommentFlowerRow,
  RecordComment,
} from "@/lib/archive-detail-types";
import { PUBLIC_PROFILE_SELECT, type AppProfile } from "@/lib/domain-types";
import UiIcon from "@/components/ui/UiIcon";
import { useLanguage } from "@/lib/i18n/useLanguage";

type CommentItem = RecordComment & {
  profile: Pick<AppProfile, "id" | "username" | "avatar_url"> | null;
  flowerCount: number;
  myFlower: CommentFlowerRow | null;
};

export default function ArchiveCommentsSection({
  recordId,
  recordOwnerId,
  recordStatusTag,
  currentUserId,
  initialCommentCount = 0,
  onCommentCountChange,
  showStatusHint = true,
  compactMobile = false,
  androidDetail = false,
  trailingAction,
  hideWriteCommentAction = false,
  showCommentInputTrigger = false,
  autoOpenComposerOnExpand,
}: {
  recordId: string;
  recordOwnerId: string;
  recordStatusTag: "help" | "resolved" | null;
  currentUserId: string | null | undefined;
  initialCommentCount?: number | null;
  onCommentCountChange?: (count: number) => void;
  showStatusHint?: boolean;
  compactMobile?: boolean;
  androidDetail?: boolean;
  trailingAction?: ReactNode;
  hideWriteCommentAction?: boolean;
  showCommentInputTrigger?: boolean;
  autoOpenComposerOnExpand?: boolean;
}) {
  const { t, language } = useLanguage();
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; scopeId: string; userId: string } | null>(null);
  const confirmedComment = deleteTarget && currentUserId && !deletingCommentId &&
    deleteTarget.scopeId === recordId && deleteTarget.userId === currentUserId
    ? comments.find((comment) => comment.id === deleteTarget.id && comment.record_id === recordId &&
        (comment.user_id === currentUserId || recordOwnerId === currentUserId))
    : undefined;
  useEffect(() => { setDeleteTarget(null); }, [recordId, currentUserId, commentsExpanded]);

  useEffect(() => {
    if (showCommentInputTrigger && composerOpen) composerInputRef.current?.focus();
  }, [composerOpen, showCommentInputTrigger]);
  const canWrite = Boolean(currentUserId);
  const canAdoptSuggestions = Boolean(
    currentUserId && currentUserId === recordOwnerId &&
    (recordStatusTag === "help" || recordStatusTag === "resolved"),
  );

  const [loadedScope, setLoadedScope] = useState("");
  const scope = JSON.stringify([recordId, currentUserId]);
  const request = useRef(0);
  const commentCount = loadedScope === scope ? comments.length : initialCommentCount || 0;
  const lastReportedCountRef = useRef<number | null>(null);

  useEffect(() => {
    if (commentsExpanded) void loadData();
    return () => { request.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId, currentUserId, commentsExpanded]);

  useEffect(() => {
    if (!onCommentCountChange || loadedScope !== scope) return;
    if (lastReportedCountRef.current === comments.length) return;
    lastReportedCountRef.current = comments.length;
    onCommentCountChange(comments.length);
  }, [comments.length, onCommentCountChange, loadedScope, scope]);

  async function loadData() {
    const ticket = ++request.current;
    setLoading(true);
    try {
    const commentsResult = await supabase
      .from("comments")
      .select("id, record_id, user_id, content, accepted, created_at")
      .eq("record_id", recordId)
      .order("created_at", { ascending: true });

    if (commentsResult.error) throw commentsResult.error;
    const commentRows = (commentsResult.data || []) as RecordComment[];
    const commentIds = commentRows.map((item) => item.id);
    const profileIds = Array.from(
      new Set(commentRows.map((item) => item.user_id).filter(Boolean)),
    );

    const [profilesResult, flowersResult] = await Promise.all([
      profileIds.length
        ? supabase
            .from("public_profiles")
            .select(PUBLIC_PROFILE_SELECT)
            .in("id", profileIds)
        : Promise.resolve({
            data: [] as Pick<AppProfile, "id" | "username" | "avatar_url">[],
          }),
      commentIds.length
        ? supabase
            .from("comment_flowers")
            .select(
              "id, record_id, comment_id, sender_user_id, receiver_user_id, created_at, revoked_at, revoke_until, reason",
            )
            .eq("record_id", recordId)
            .in("comment_id", commentIds)
        : Promise.resolve({ data: [] as CommentFlowerRow[] }),
    ]);

    const profileMap = new Map<
      string,
      Pick<AppProfile, "id" | "username" | "avatar_url">
    >();
    for (const profile of (profilesResult.data || []) as Pick<
      AppProfile,
      "id" | "username" | "avatar_url"
    >[]) {
      profileMap.set(profile.id, profile);
    }

    const flowers = (flowersResult.data || []) as CommentFlowerRow[];

    const nextComments: CommentItem[] = commentRows.map((comment) => {
      const flowerRows = flowers.filter(
        (item) => item.comment_id === comment.id && !item.revoked_at,
      );
      const myFlower =
        flowers.find(
          (item) =>
            item.comment_id === comment.id &&
            item.sender_user_id === currentUserId,
        ) || null;

      return {
        ...comment,
        profile: profileMap.get(comment.user_id) || null,
        flowerCount: flowerRows.length,
        myFlower,
      };
    });

    if (ticket !== request.current) return;
    setLoadedScope(scope);
    setComments(nextComments);
    } catch { if (ticket === request.current) showToast(language === "zh" ? "评论读取失败，请重试。" : "Could not load comments."); }
    finally { if (ticket === request.current) setLoading(false); }
  }

  async function handleSubmitComment() {
    const content = commentText.trim();
    if (!currentUserId) {
      showToast(t.archive_comments.login_required);
      return;
    }
    if (!content) {
      showToast(t.archive_comments.comment_required);
      return;
    }


    setSubmitting(true);
    const { error } = await supabase.from("comments").insert({
      record_id: recordId,
      user_id: currentUserId,
      content,
    });
    setSubmitting(false);

    if (error) {
      showToast(t.archive_comments.send_failed);
      return;
    }

    setCommentText("");
    setCommentsExpanded(true);
    setComposerOpen(false);
    showToast(t.archive_comments.sent);
    await loadData();
  }

  function mobileCommentActionButtonStyle(active: boolean) {
  return {
    border: "none",
    background: "transparent",
    color: active ? "#3f6b34" : "#6f7b69",
    fontSize: 13,
    fontWeight: 400,
    padding: "4px 0",
    cursor: "pointer",
  } as const;
  }

  async function handleDeleteComment(comment: CommentItem) {
    const canDelete = Boolean(
      currentUserId &&
        (currentUserId === comment.user_id || currentUserId === recordOwnerId),
    );

    if (!canDelete) {
      showToast(t.archive_comments.delete_forbidden);
      return;
    }

    if (deletingCommentId || comment.record_id !== recordId) return;

    setDeletingCommentId(comment.id);
    const { error } = await supabase
      .from("comments")
      .delete()
      .eq("id", comment.id);
    setDeletingCommentId(null);

    if (error) {
      showToast(t.archive_comments.delete_failed);
      return;
    }

    setComments((prev) => prev.filter((item) => item.id !== comment.id));
    showToast(t.archive_comments.deleted);
  }

  async function handleSendFlower(comment: CommentItem) {
    if (!currentUserId || !canAdoptSuggestions) {
      showToast(t.archive_comments.adoption_unavailable);
      return;
    }
    if (comment.user_id === currentUserId) {
      showToast(t.archive_comments.self_helpful_forbidden);
      return;
    }
    if (comment.myFlower && !comment.myFlower.revoked_at) {
      showToast(t.archive_comments.already_helpful);
      return;
    }


    const { error } = await supabase.rpc("set_comment_adoption", {
      p_comment_id: comment.id,
      p_active: true,
    });

    if (error) {
      showToast(t.archive_comments.mark_failed);
      return;
    }

    showToast(t.archive_comments.marked_helpful);
    await loadData();
  }

  async function handleRevokeFlower(comment: CommentItem) {
    const flower = comment.myFlower;
    if (!flower || !currentUserId) return;

    const { error } = await supabase.rpc("set_comment_adoption", {
      p_comment_id: comment.id,
      p_active: false,
    });

    if (error) {
      showToast(t.archive_comments.revoke_failed);
      return;
    }

    showToast(t.archive_comments.revoked);
    await loadData();
  }

  const commentHint = useMemo(() => {
    if (recordStatusTag === "help")
      return t.archive_comments.help_hint;
    if (recordStatusTag === "resolved")
      return t.archive_comments.resolved_hint;
    return "";
  }, [recordStatusTag, t]);

  return (
    <section
      style={{
        marginTop: compactMobile ? 4 : 8,
        paddingTop: compactMobile ? 4 : 8,
        borderTop: compactMobile ? "none" : "1px dashed #edf1ea",
      }}
    >
      <div
        style={{
          display: "flex",
          gap: compactMobile ? 12 : 6,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <button
          type="button"
          onClick={() =>
            setCommentsExpanded((prev) => {
              const next = !prev;
              if (autoOpenComposerOnExpand !== undefined) {
                setComposerOpen(autoOpenComposerOnExpand && next);
              } else if (compactMobile && next && canWrite) {
                setComposerOpen(true);
              }
              return next;
            })
          }
          style={
            compactMobile
              ? mobileCommentActionButtonStyle(commentsExpanded)
              : smallActionButtonStyle(
                  commentsExpanded ? "#f3f8f1" : "#fff",
                  commentsExpanded ? "#3f6b34" : "#667066",
                  commentsExpanded ? "#cfe0c9" : "#dfe5dc",
                )
          }
        >
          {compactMobile
            ? `${t.archive_comments.comments} ${commentCount}`
            : `${
                commentsExpanded
                  ? t.archive_comments.collapse_comments
                  : t.archive_comments.comments
              } · ${commentCount}`}
        </button>

        {trailingAction ? (
          <div style={{ marginLeft: compactMobile ? "auto" : undefined, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
            {trailingAction}
          </div>
        ) : null}

        {!compactMobile && !hideWriteCommentAction && canWrite ? (
          <button
            type="button"
            onClick={() => {
              setCommentsExpanded(true);
              setComposerOpen(true);
            }}
            style={smallActionButtonStyle("#f8fbf6", "#4c7441", "#dbe9d6")}
          >
            {t.archive_comments.write_comment}
          </button>
        ) : !compactMobile && !hideWriteCommentAction ? (
          <span style={{ fontSize: 12, color: "#8b9688" }}>
            {t.archive_comments.login_to_comment}
          </span>
        ) : null}

        {showStatusHint && commentHint && !commentsExpanded ? (
          <span
            style={{
              fontSize: 12,
              color: recordStatusTag === "help" ? "#9a6232" : "#4f7a55",
            }}
          >
            {recordStatusTag === "help"
              ? t.archive_comments.help_open
              : t.archive_comments.resolved}
          </span>
        ) : null}
      </div>

      {commentsExpanded ? (
        <div style={{ marginTop: 8 }}>
          {showStatusHint && commentHint ? (
            <div
              style={{
                marginBottom: 8,
                fontSize: 12,
                color: "#7c8878",
                lineHeight: 1.5,
              }}
            >
              {commentHint}
            </div>
          ) : null}

          <div style={{ display: "grid", gap: 0 }}>
            {loading ? (
              <div style={{ fontSize: 12, color: "#7c8878" }}>
                {t.archive_comments.comments_loading}
              </div>
            ) : comments.length === 0 ? null : (
              comments.map((comment) => {
                const adoptedByMe = Boolean(comment.myFlower && !comment.myFlower.revoked_at);
                const username = comment.profile?.username || t.archive_comments.default_user;
                const canDeleteComment = Boolean(
                  currentUserId &&
                    (currentUserId === comment.user_id ||
                      currentUserId === recordOwnerId),
                );

                return (
                  <article
                    key={comment.id}
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      gap: 8,
                      padding: "6px 0",
                      borderTop: "1px solid #edf1ea",
                      fontSize: 12,
                      color: "#536050",
                      lineHeight: 1.45,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        flex: "1 1 220px",
                        minWidth: 0,
                        color: "#263324",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {comment.content}
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        gap: 5,
                        alignItems: "center",
                        color: "#a0aa9c",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <InternalLink
                        href={`/user/${comment.user_id}/profile`}
                        style={{
                          color: androidDetail ? "#7d8a78" : "#285637",
                          fontWeight: 400,
                          textDecoration: "none",
                        }}
                      >
                        {username}
                      </InternalLink>
                      <span>·</span>
                      <span>{formatDateTime(comment.created_at)}</span>
                    </span>
                    {comment.user_id !== currentUserId && canAdoptSuggestions ? (
                      <button
                        type="button"
                        onClick={() => void (adoptedByMe
                          ? handleRevokeFlower(comment)
                          : handleSendFlower(comment))}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: adoptedByMe ? "#39753a" : "#557a4f",
                          fontSize: 12,
                          fontWeight: adoptedByMe ? 750 : 650,
                          padding: 0,
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <UiIcon name={adoptedByMe ? "helpful-filled" : "helpful"} size={14} />{" "}
                        {adoptedByMe ? t.archive_comments.marked : t.archive_comments.helpful}
                        {comment.flowerCount > 0 ? ` ${comment.flowerCount}` : ""}
                      </button>
                    ) : comment.flowerCount > 0 ? (
                      <span style={{ color: "#557a4f", whiteSpace: "nowrap" }}>
                        <UiIcon name="helpful" size={14} /> {t.archive_comments.helpful} {comment.flowerCount}
                      </span>
                    ) : null}
                    {canDeleteComment ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (currentUserId && !deletingCommentId) setDeleteTarget({ id: comment.id, scopeId: recordId, userId: currentUserId });
                        }}
                        disabled={deletingCommentId === comment.id}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#a07b73",
                          fontSize: 12,
                          padding: 0,
                          cursor:
                            deletingCommentId === comment.id
                              ? "default"
                              : "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {deletingCommentId === comment.id
                          ? t.archive_comments.deleting
                          : t.archive_comments.delete}
                      </button>
                    ) : null}

                  </article>
                );
              })
            )}
          </div>

          {showCommentInputTrigger && canWrite && !composerOpen ? (
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              aria-label={t.archive_comments.composer_placeholder}
              style={{
                width: "100%",
                minHeight: 42,
                marginTop: 10,
                padding: "10px 12px",
                border: "1px solid #dce5d7",
                borderRadius: 12,
                textAlign: "left",
                fontSize: 13,
                color: "#8b9688",
                background: "#fff",
                cursor: "text",
              }}
            >
              {t.archive_comments.composer_placeholder}
            </button>
          ) : null}

          {composerOpen ? (
            <div style={{ marginTop: 10 }}>
              {canWrite ? (
                <>
                  <textarea
                    ref={composerInputRef}
                    value={commentText}
                    onChange={(event) => setCommentText(event.target.value)}
                    placeholder={t.archive_comments.composer_placeholder}
                    rows={2}
                    style={{
                      width: "100%",
                      borderRadius: 12,
                      border: "1px solid #dce5d7",
                      padding: 10,
                      fontSize: 13,
                      resize: "vertical",
                      outline: "none",
                      background: "#fff",
                    }}
                  />
                  <div
                    style={{
                      marginTop: 6,
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ fontSize: 11, color: "#7b8776" }}>
                      {t.archive_comments.trace_prefix}{" "}
                      <InternalLink
                        href="/profile/helpful"
                        style={{ color: "#4c7b3f" }}
                      >
                        {t.archive_comments.trace_link}
                      </InternalLink>{" "}
                      {t.archive_comments.trace_suffix}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setComposerOpen(false)}
                        style={smallActionButtonStyle(
                          "#fff",
                          "#7b8776",
                          "#dfe5dc",
                        )}
                      >
                        {t.archive_comments.cancel}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSubmitComment()}
                        disabled={submitting}
                        style={{
                          border: "1px solid #d7e4d0",
                          background: "#f6fbf3",
                          color: "#365b2e",
                          borderRadius: 999,
                          padding: "8px 14px",
                          fontSize: 13,
                          cursor: "pointer",
                        }}
                      >
                        {submitting
                          ? t.archive_comments.sending
                          : t.archive_comments.publish_comment}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: 12, color: "#7b8776" }}>
                  {t.archive_comments.login_to_comment}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      <AppConfirmDialog
        open={Boolean(confirmedComment)}
        title={t.archive_comments.delete}
        message={t.archive_comments.delete_confirm}
        cancelLabel={t.cancel}
        confirmLabel={t.archive_comments.delete}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const comment = confirmedComment;
          setDeleteTarget(null);
          if (comment) void handleDeleteComment(comment);
        }}
      />
    </section>
  );
}
