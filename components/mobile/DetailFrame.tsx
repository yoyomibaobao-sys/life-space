import MobilePageHeaderView from "./MobilePageHeaderView";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function DetailFrame({ onBack, title, cover }: {
  onBack: () => void;
  title?: string;
  cover?: string | null;
}) {
  const { language, t } = useLanguage();
  return <>
    <MobilePageHeaderView title={title || (language === "zh" ? "项目详情" : "Project details")}
      showBack onBack={onBack} ariaLabel={t.nav.back} />
    <main aria-busy="true" className="app-detail-frame">
      {cover ? <img alt="" src={cover} fetchPriority="high" /> : <div />}
      <div /><div />
    </main>
  </>;
}
