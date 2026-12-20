import type { CSSProperties } from "react";

export function mobileFollowStyle(followed: boolean): CSSProperties {
  return {
    flexShrink: 0,
    minHeight: 34,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    border: followed ? "1px solid #cfe2c8" : "1px solid #c9d6c4",
    borderRadius: 999,
    background: followed ? "#edf7ea" : "#fff",
    color: "#35693d",
    padding: "0 10px",
    fontSize: 12,
    fontWeight: 650,
    lineHeight: 1.15,
    whiteSpace: "nowrap",
    cursor: "pointer",
  };
}

export function projectPageFollowStyle(followed: boolean): CSSProperties {
  return {
    minHeight: 34,
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    border: followed ? "1px solid #cfe2c8" : "1px solid #c9d6c4",
    borderRadius: 999,
    background: followed ? "#edf7ea" : "#fff",
    color: "#35693d",
    padding: "0 10px",
    fontSize: 12.5,
    fontWeight: 650,
    whiteSpace: "nowrap",
    cursor: "pointer",
  };
}
