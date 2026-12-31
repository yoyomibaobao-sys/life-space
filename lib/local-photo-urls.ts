import { normalizeLocalImageBlob } from "@/lib/local-image-blob";
import type { LocalImage } from "@/lib/local-offline-db";

// IndexedDB returns fresh Blob objects on each read. Local media IDs are
// immutable across reads and change when a photo is replaced.
export class LocalPhotoUrls {
  private urls = new Map<string,string>();

  begin(owner: string, archive: string) {
    const used = new Set<string>();
    return {
      read: (image: LocalImage) => {
        const blob = normalizeLocalImageBlob(image.blob, image.mime_type);
        if (!blob) return "";
        const key = JSON.stringify([owner, archive, image.archive_id, image.record_id,
          image.id, image.created_at, image.sync.client_operation_id, blob.size, blob.type]);
        used.add(key);
        const current = this.urls.get(key);
        if (current) return current;
        try {
          const url = URL.createObjectURL(blob);
          this.urls.set(key, url);
          return url;
        } catch { return ""; }
      },
      finish: () => this.releaseExcept(used),
    };
  }

  releaseExcept(used = new Set<string>()) {
    for (const [key, url] of this.urls) {
      if (!used.has(key)) {
        URL.revokeObjectURL(url);
        this.urls.delete(key);
      }
    }
  }
}
