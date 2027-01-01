import UiIcon from "@/components/ui/UiIcon";
import type { CSSProperties, ReactNode } from "react";

const action: CSSProperties = {
  width: 32, height: 32, padding: 0, borderRadius: 6,
  background: "#fff", color: "#42663b", display: "grid", placeItems: "center",
  border: "1px solid #dce4d6", cursor: "pointer", lineHeight: 1,
};

export default function InlineAttributeEditor({
  original, children, busy, disabled, onConfirm, onCancel, confirm, cancel, error, saving,
}: {
  original: ReactNode; children: ReactNode; busy: boolean; disabled?: boolean;
  onConfirm: () => void; onCancel: () => void;
  confirm: string; cancel: string; error?: string | null; saving: string;
}) {
  return (
    <div style={{ position: "relative", minWidth: 0 }}>
      {/* Keep the original value's line wrapping and height while editing. */}
      <div aria-hidden="true" style={{ visibility: "hidden" }}>{original}</div>
      <div style={{ position: "absolute", inset: 0, display: "grid", alignItems: "center",
        gridTemplateRows: "minmax(0, 1fr)", gridTemplateColumns: "minmax(0, 1fr) 32px 32px", gap: 2 }}>
        <div inert={busy || undefined} style={{ minWidth: 0 }}>{children}</div>
        <button type="button" aria-label={confirm} disabled={busy || disabled}
          style={action} onClick={onConfirm}>{busy ? "…" : <UiIcon name="check" size={17} strokeWidth={1.8} />}</button>
        <button type="button" aria-label={cancel} disabled={busy} style={{ ...action, color: "#757d74" }} onClick={onCancel}><UiIcon name="close" size={17} strokeWidth={1.8} /></button>
      </div>
      {(error || busy) && (
        <span role={error ? "alert" : "status"} style={{ position: "absolute", top: "calc(100% + 6px)",
          left: 0, background: "#fff", color: error ? "#b4544d" : "#7d8a76", padding: 4, fontSize: 12 }}>
          {error || saving}
        </span>
      )}
    </div>
  );
}
