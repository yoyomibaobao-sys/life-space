"use client";
import { useContext } from "react";
import { AppCardContext } from "./AppCardContext";
import UiIcon from "@/components/ui/UiIcon";

export default function CardFollowerCount({ value, label }: { value: string | number; label: string }) {
  const app = useContext(AppCardContext);
  return (
    <span data-follower-count role="img" aria-label={label} style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", verticalAlign: "middle" }}>
      {app && <UiIcon name="user" size={14} strokeWidth={1.75} />}
      {value}
      {!app && <UiIcon name="follow" size={14} strokeWidth={1.75} />}
    </span>
  );
}
