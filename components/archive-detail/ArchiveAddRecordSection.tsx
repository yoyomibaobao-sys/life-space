"use client";

import { useLayoutEffect, useState } from "react";
import AddRecord from "@/app/archive/[id]/AddRecord";
import ArchiveRecordComposer from "@/components/archive-ui/ArchiveRecordComposer";
import type { ArchiveCycle } from "@/lib/archive-detail-types";
import type { PhotoQuality } from "@/lib/record-photo-quality";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function ArchiveAddRecordSection({
  projectTitle,
  cycleEnabled,
  archiveId,
  archiveCategory,
  archiveIsPublic,
  activeCycles = [],
  onRecordCreated,
  mobileMode = false,
  open = true,
  onClose,
  initialFiles,
  initialCapturedAt,
  initialNote,
  initialTimeMode,
  initialRecordTime,
  initialCustomTime,
  initialVisibility,
  initialSplitByDate,
  initialQualities,
  autoSubmit = false,
  hideCycleSelection = false,
  forceUnassignedCycle = false,
  onTransferChange,
  publicationAccess,
}: {
  projectTitle?: string;
  cycleEnabled?: boolean;
  archiveId: string;
  archiveCategory?: string | null;
  archiveIsPublic: boolean;
  activeCycles?: ArchiveCycle[];
  onRecordCreated?: () => void | Promise<void>;
  mobileMode?: boolean;
  open?: boolean;
  onClose?: () => void;
  initialFiles?: File[];
  initialCapturedAt?: (string | null)[];
  initialNote?: string;
  initialTimeMode?: "exif" | "custom";
  initialRecordTime?: string;
  initialCustomTime?: string;
  initialVisibility?: "public" | "private";
  initialSplitByDate?: boolean;
  initialQualities?: Map<File, PhotoQuality>;
  autoSubmit?: boolean;
  hideCycleSelection?: boolean;
  forceUnassignedCycle?: boolean;
  onTransferChange?: (active:boolean)=>void;
  publicationAccess?: Parameters<typeof AddRecord>[0]["publicationAccess"];
}) {
  const [transferring, setTransferring] = useState(false);
  useLayoutEffect(() => {
    onTransferChange?.(transferring && open);
    return () => onTransferChange?.(false);
  }, [transferring, open, onTransferChange]);
  const { t } = useLanguage();

  if (mobileMode && !open) return null;

  return (
    <ArchiveRecordComposer transferring={transferring && open} title={projectTitle}
      mobileMode={mobileMode}
      open={open}
      onClose={onClose}
    >
      <AddRecord onTransferring={mobileMode && publicationAccess ? setTransferring : undefined} onCancel={projectTitle ? onClose : undefined} cycleEnabled={cycleEnabled}
        archiveId={archiveId}
        archiveCategory={archiveCategory}
        archiveIsPublic={archiveIsPublic}
        activeCycles={activeCycles}
        placeholder={t.record.placeholder}
        mobileMode={mobileMode}
        onRecordCreated={onRecordCreated}
        initialFiles={initialFiles}
        initialCapturedAt={initialCapturedAt}
        initialNote={initialNote}
        initialTimeMode={initialTimeMode}
        initialRecordTime={initialRecordTime}
        initialCustomTime={initialCustomTime}
        initialVisibility={initialVisibility}
        initialSplitByDate={initialSplitByDate}
        initialQualities={initialQualities}
        autoSubmit={autoSubmit}
        hideCycleSelection={hideCycleSelection}
        forceUnassignedCycle={forceUnassignedCycle}
        publicationAccess={publicationAccess}
      />
    </ArchiveRecordComposer>
  );
}
