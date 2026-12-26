import MobilePageHeaderView from "./MobilePageHeaderView";
import { useShellPageOptions } from "@/components/navigation/ShellPageOptions";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function DetailFrame({ onBack, title, cover }: {
  onBack: () => void;
  title?: string;
  cover?: string | null;
}) {
  const { language, t } = useLanguage();
  const { detailPreview } = useShellPageOptions();
  const image = cover || detailPreview?.cover;
  return <>
    <MobilePageHeaderView title={detailPreview?.title || title || (language === "zh" ? "项目详情" : "Project details")}
      showBack onBack={onBack} ariaLabel={t.nav.back} />
    <main aria-busy="true" className="app-detail-frame">
      {image ? <img alt="" src={image} fetchPriority="high" /> : null}
    </main>
  </>;
}
