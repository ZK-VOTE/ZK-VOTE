const BIDI_CONTROL_REGEX = /[\u202A-\u202E\u2066-\u2069]/;

export interface ProposalTemplateEntry {
  id: string;
  version: string;
  owner: string;
  reviewStatus: "approved" | "pending_review";
  locales: Record<string, { title: string; body: string }>;
}

export function findMissingTranslationKeys(
  baseLocale: Record<string, string>,
  targetLocale: Record<string, string>,
): string[] {
  return Object.keys(baseLocale).filter(
    (key) => typeof targetLocale[key] !== "string" || targetLocale[key].trim() === "",
  );
}

export function validateProposalTemplate(template: ProposalTemplateEntry): void {
  if (!template.id || !template.version || !template.owner) {
    throw new Error("Malformed template: id, version, and owner are required");
  }
  for (const [locale, content] of Object.entries(template.locales)) {
    if (!content.title || !content.body) {
      throw new Error(`Malformed template ${template.id} for locale ${locale}`);
    }
    if (
      BIDI_CONTROL_REGEX.test(content.title) ||
      BIDI_CONTROL_REGEX.test(content.body)
    ) {
      throw new Error(`Unsafe bidi control character in template ${template.id}`);
    }
  }
}

export function sanitizeBidiText(input: string): string {
  return input.replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
}
