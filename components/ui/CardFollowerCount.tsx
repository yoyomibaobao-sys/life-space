import UiIcon from "@/components/ui/UiIcon";

export default function CardFollowerCount({ value, label }: { value: string | number; label: string }) {
  return (
    <span role="img" aria-label={label} style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", verticalAlign: "middle" }}>
      {value}
      <UiIcon name="follow" size={14} strokeWidth={1.75} />
    </span>
  );
}
