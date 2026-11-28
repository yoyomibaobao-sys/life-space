"use client";

import {
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import ArchiveToolbar from "@/components/archive/ArchiveToolbar";
import ArchiveSourceSwitcher, {
  type ArchiveSourceOption,
} from "@/components/archive-ui/ArchiveSourceSwitcher";
import ConnectivityNotice from "@/components/mobile/ConnectivityNotice";
import type { ArchiveCategory } from "@/lib/archive-categories";
import { useLanguage } from "@/lib/i18n/useLanguage";

type Props<T extends string> = {
  statsText?: ReactNode;
  sourceOptions: Array<ArchiveSourceOption<T>>;
  activeSource: T;
  onSelectSource: (source: T) => void;
  onCreateArchive: (category: ArchiveCategory) => void;
  createDisabled?: boolean;
  createDisabledTitle?: string;
  createDisabledHref?: string;
  showCreateToolbar?: boolean;
  headerSlot?: ReactNode;
  sectionNavSlot?: ReactNode;
  filtersSlot?: ReactNode;
  noticeSlot?: ReactNode;
  sourceTrailingSlot?: ReactNode;
  packVisibleSources?: boolean;
  showSourceSwitcher?: boolean;
  children: ReactNode;
  online?: boolean;
  showConnectivityNotice?: boolean;
};

export default function ArchiveWorkspaceTemplate<T extends string>({
  statsText,
  sourceOptions,
  activeSource,
  onSelectSource,
  onCreateArchive,
  createDisabled,
  createDisabledTitle,
  createDisabledHref,
  showCreateToolbar = true,
  headerSlot,
  sectionNavSlot,
  filtersSlot,
  noticeSlot,
  sourceTrailingSlot,
  packVisibleSources = false,
  showSourceSwitcher = true,
  children,
  online: controlledOnline,
  showConnectivityNotice = true,
}: Props<T>) {
  const { t } = useLanguage();
  const [online, setOnline] = useState(true);

  useEffect(() => {
    if (controlledOnline !== undefined) return;
    const refresh = () => setOnline(navigator.onLine);
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, [controlledOnline]);

  return (
    <>
      {statsText ? <div style={statsStyle}>{statsText}</div> : null}

      <div className="ls-sticky-workspace-controls" data-ls-sticky-workspace-controls="true" data-includes-header={Boolean(headerSlot)}>
      {headerSlot ? <div className="ls-sticky-workspace-header">{headerSlot}</div> : null}
      {sectionNavSlot}
      {showSourceSwitcher ? (
        <ArchiveSourceSwitcher
          options={sourceOptions}
          activeValue={activeSource}
          onSelect={onSelectSource}
          trailingSlot={sourceTrailingSlot}
          packVisibleSources={packVisibleSources}
        />
      ) : null}

      {showCreateToolbar ? (
        <ArchiveToolbar
          onCreateArchive={onCreateArchive}
          createDisabled={createDisabled}
          createDisabledTitle={createDisabledTitle}
          createDisabledHref={createDisabledHref}
        />
      ) : null}

      {filtersSlot}
      </div>
      {showConnectivityNotice && !(controlledOnline ?? online) ? (
        <ConnectivityNotice message={t.archive_workspace.offline_notice} />
      ) : null}
      {noticeSlot}

      <section style={projectListStyle}>{children}</section>
    </>
  );
}

const statsStyle: CSSProperties = {
  fontSize: 14,
  color: "#6f7b6a",
  marginBottom: 18,
};

const projectListStyle: CSSProperties = {
  marginTop: 0,
};
