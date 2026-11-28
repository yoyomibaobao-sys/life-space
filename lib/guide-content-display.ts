// Render authored guide content as supplied. Editorial filtering and deduplication
// belong to the data-editing workflow, never to the client.
export function guideText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}
export function guideTextItems(value: unknown): string[] {
  const text = guideText(value);
  return text === null ? [] : text.split(/\r\n|\n/).filter(line => line.trim().length > 0);
}
