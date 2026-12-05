"use client";

import AddRecord from "@/app/archive/[id]/AddRecord";
import ArchiveRecordComposer from "@/components/archive-ui/ArchiveRecordComposer";
import type { ArchiveCycle } from "@/lib/archive-detail-types";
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
  publicationAccess?: Parameters<typeof AddRecord>[0]["publicationAccess"];
}) {
  const { t } = useLanguage();

  if (mobileMode && !open) return null;

  return (
    <ArchiveRecordComposer title={projectTitle}
      mobileMode={mobileMode}
      open={open}
      onClose={onClose}
    >
      <AddRecord onCancel={projectTitle ? onClose : undefined} cycleEnabled={cycleEnabled}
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
        publicationAccess={publicationAccess}
      />
    </ArchiveRecordComposer>
  );
}
