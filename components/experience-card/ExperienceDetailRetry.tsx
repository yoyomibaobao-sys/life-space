import { useLanguage } from "@/lib/i18n/useLanguage";

export default function ExperienceDetailRetry({ onRetry }: { onRetry: () => void }) {
  const { language } = useLanguage();
  return <section style={{ margin: 14, padding: 18, borderRadius: 15, background: "#fff", color: "#667163", textAlign: "center" }}>
    <p>{language === "zh" ? "这张经验卡暂时无法加载。" : "This experience card is unavailable."}</p>
    <button type="button" onClick={onRetry} style={{ padding: "8px 16px", border: "1px solid #cad8c6", borderRadius: 999, background: "#f6f8f3", color: "#365a34" }}>
      {language === "zh" ? "重新加载" : "Reload"}
    </button>
  </section>;
}
