"use client";

import { useState } from "react";
import { languageInlineStyle, mobileGroupedRowStyle } from "@/components/profile/MobileProfilePresentation";
import { photoQualities, defaultPhotoQuality, saveDefaultPhotoQuality, photoQualityLabel, type PhotoQuality } from "@/lib/record-photo-quality";

export default function RecordPhotoQualityPreference({ ownerId, language, grouped = false }: { ownerId: string; language: string; grouped?: boolean }) {
  return <QualityRow key={ownerId} ownerId={ownerId} language={language} grouped={grouped} />;
}

function QualityRow({ ownerId, language, grouped }: { ownerId: string; language: string; grouped: boolean }) {
  const [quality, setQuality] = useState(() => defaultPhotoQuality(ownerId));
  const [failed, setFailed] = useState(false);
  const label = language === "zh" ? "记录照片的默认画质" : "Default upload quality for record photos";
  return <div style={{ ...languageInlineStyle, ...(grouped ? mobileGroupedRowStyle : {}), flexWrap: "wrap" }}>
    <label style={{ fontSize: 14, fontWeight: grouped ? 750 : 500, color: "#334c32", display: "flex", flex: "1 1 100%", minWidth: 0, alignItems: "center", justifyContent: "space-between", flexWrap: grouped ? "nowrap" : "wrap", gap: 8 }}>
      <span data-profile-preference-title style={{minWidth:0}}>{grouped && language === "zh" ? <>记录照片的<br />默认画质</> : label}</span>
      <select value={quality} onChange={event => {
        const value = event.target.value as PhotoQuality;
        if (!photoQualities.includes(value)) return;
        try { saveDefaultPhotoQuality(ownerId, value); setQuality(value); setFailed(false); }
        catch { setFailed(true); }
      }} style={{ maxWidth: "100%", flexShrink: 0, padding: "6px 10px", border: "1px solid #dfe8da", borderRadius: 8, color: "#334c32", background: "#f7f9f5", font: "inherit", fontWeight: 500 }}>
        {photoQualities.map(q => <option key={q} value={q}>{photoQualityLabel(q, language)}</option>)}
      </select>
    </label>
    {failed ? <span role="alert" style={{ fontSize: 13 }}>{language === "zh" ? "未能保存画质设置，请重试。" : "Could not save the quality preference. Try again."}</span> : null}
  </div>;
}
