"use client";

export default function AdminTrialCleanupPreview({ language }: { language: "zh" | "en" }) {
  const zh = language === "zh";

  return (
    <div role="note" style={{ display: "grid", gap: 8 }}>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
        {zh
          ? "历史云体验（Trial）清理预览已冻结。此处不再调用旧版预览RPC，也不会执行删除；Free长期免费30MB不属于试用资料，任何闲置回收规则尚未确定。"
          : "The legacy cloud-trial cleanup preview is frozen. This section no longer calls the old preview RPC or performs deletion; it is not the Free-tier 30 MB idle-data cleanup."}
      </p>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.7, color: "#8c4d36" }}>
        {zh
          ? "目前没有已批准的Free闲置资料自动回收规则。未来如需讨论，必须另行评估并经用户确认，不得按365天未登录直接回收。"
          : "No automatic Free-tier idle-data cleanup rule has been approved. Any future policy requires separate evaluation and user confirmation; 365 days of inactivity alone must not trigger deletion."}
      </p>
    </div>
  );
}
