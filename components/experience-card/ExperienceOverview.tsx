import type { CSSProperties } from "react";
import InternalLink from "@/components/navigation/InternalLink";

export function OverviewItem({
  label,
  value,
  href,
  wide,
}: {
  label: string;
  value: string;
  href?: string | null;
  wide?: boolean;
}) {
  const content = (
    <>
      <span style={overviewLabelStyle}>{label}</span>
      <strong style={href ? overviewLinkValueStyle : overviewValueStyle}>{value}</strong>
    </>
  );

  return href ? (
    <InternalLink href={href} data-wide-project={wide || undefined} style={{ ...overviewItemStyle, ...overviewLinkItemStyle }}>
      {content}
    </InternalLink>
  ) : (
    <div style={overviewItemStyle}>{content}</div>
  );
}

export function getSystemNameHref({
  category,
  speciesId,
  systemName,
}: {
  category: string | null;
  speciesId: string | null;
  systemName: string;
}) {
  if (!systemName) return null;
  if (category === "plant" && speciesId) return `/plant/${speciesId}`;

  const params = new URLSearchParams();
  params.set("q", systemName);
  if (
    category === "plant" ||
    category === "system" ||
    category === "insect_fish" ||
    category === "other"
  ) {
    params.set("section", category);
  }
  if (!params.has("section")) params.set("section", "other");
  return `/plant?${params.toString()}`;
}

export const overviewItemStyle: CSSProperties = {
  minWidth: 0,
  display: "grid",
  gridTemplateColumns: "56px minmax(0, 1fr)",
  alignItems: "baseline",
  gap: 8,
  padding: "2px 0",
};

const overviewLinkItemStyle: CSSProperties = {
  cursor: "pointer",
  minHeight: 28,
  boxSizing: "border-box",
  color: "inherit",
  textDecoration: "none",
};

export const overviewLabelStyle: CSSProperties = {
  color: "#879283",
  fontSize: 12,
  lineHeight: 1.45,
  whiteSpace: "nowrap",
};

export const overviewValueStyle: CSSProperties = {
  minWidth: 0,
  color: "#42513f",
  fontSize: 13,
  lineHeight: 1.45,
  fontWeight: 750,
  overflowWrap: "anywhere",
};

const overviewLinkValueStyle: CSSProperties = {
  ...overviewValueStyle,
  color: "#3f6f40",
  textDecoration: "underline",
  textDecorationThickness: "1px",
  textUnderlineOffset: "3px",
};
