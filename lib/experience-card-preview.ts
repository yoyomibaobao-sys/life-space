type ExperienceCardPreview = { id: string; title: string; coverUrl: string | null; timestamp: number };
let preview: ExperienceCardPreview | null = null;
export function rememberExperienceCardPreview(id: string, title: string, coverUrl?: string | null) { preview = { id, title, coverUrl: coverUrl ?? null, timestamp: Date.now() }; }
export function getExperienceCardPreview(id: string): ExperienceCardPreview | null { return preview && preview.id === id && Date.now() - preview.timestamp < 10000 ? preview : null; }