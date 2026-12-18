import { getMediaObjectPath, type MediaUrlSource } from "./media-urls";

type Cover = { cover_image_path?: string | null; cover_image_url?: string | null };
type Candidate = MediaUrlSource & { id: string };

// A missing cover is not a match. Storage-backed rows often have null URLs;
// use the canonical object path and select at most one displayed card.
export function getSelectedMarketCoverId(cover: Cover, media: Candidate[]): string | null {
  const path = getMediaObjectPath({ path: cover.cover_image_path, url: cover.cover_image_url });
  if (path) return media.find(row => getMediaObjectPath(row) === path)?.id ?? null;
  const url = cover.cover_image_url?.trim();
  return url ? media.find(row => row.url?.trim() === url)?.id ?? null : null;
}
