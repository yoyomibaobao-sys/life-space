import type { CSSProperties, ReactNode } from "react";

const action: CSSProperties = {
  width: 32, height: 32, padding: 0, borderRadius: 6,
  background: "#fff", color: "#42663b", display: "grid", placeItems: "center",
  border: "1px solid #dce4d6", cursor: "pointer", lineHeight: 1,
};

function ActionIcon({ confirm = false }: { confirm?: boolean }) {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={confirm ? "M4 10l4 4 8-9" : "M5 5l10 10M15 5L5 15"} />
    </svg>
  );
}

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
          style={action} onClick={onConfirm}>{busy ? "…" : <ActionIcon confirm />}</button>
        <button type="button" aria-label={cancel} disabled={busy} style={{ ...action, color: "#757d74" }} onClick={onCancel}><ActionIcon /></button>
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
