import MobilePageHeaderView from "./MobilePageHeaderView";
import { useShellPageOptions } from "@/components/navigation/ShellPageOptions";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function DetailFrame({ onBack, title, cover, wrapTitle = false }: {
  wrapTitle?: boolean;
  onBack: () => void;
  title?: string;
  cover?: string | null;
}) {
  const { language, t } = useLanguage();
  const { detailPreview } = useShellPageOptions();
  const image = cover || detailPreview?.cover;
  return <>
    <MobilePageHeaderView title={detailPreview?.title || title || (wrapTitle ? "" : language === "zh" ? "项目详情" : "Project details")}
      wrapTitle={wrapTitle} showBack onBack={onBack} ariaLabel={t.nav.back} />
    <main aria-busy="true" aria-label={wrapTitle ? t.experience.reading_card : undefined} className="app-detail-frame">
      {image ? <img alt="" src={image} fetchPriority="high" /> : null}
    </main>
  </>;
}
