// Phase 4B, section 3 -- outreach email templates (Settings -> Outreach).
// The CRM never sends these: "Use template" fills the placeholders and offers
// Copy and "Open in email" (a mailto: link), so cold emails go from the
// owner's own mailbox. Pure (no DB, no Next, no imports) and proven by
// scripts/check-outreach-templates.mjs.

export const OUTREACH_PLACEHOLDERS = ["contactName", "firstName", "prospectName", "rooms", "ownerName"] as const;

export type OutreachTemplate = { key: string; name: string; subject: string; body: string };

export const defaultOutreachTemplates: OutreachTemplate[] = [
  {
    key: "hotel-introduction",
    name: "Hotel introduction",
    subject: "Bathroom resealing for {prospectName}",
    body:
      "Hi {firstName},\n\nI run Premier Clean & Seal -- we strip out and replace tired, mouldy bath and shower sealant in hotels, working room by room around your bookings so nothing has to close.\n\nWith {rooms} rooms at {prospectName}, a planned reseal programme keeps bathrooms looking fresh for guests and inspections. I'd be glad to look at a couple of rooms and give you a fixed price per room.\n\nWould a short visit in the next couple of weeks suit?\n\nKind regards,\n{ownerName}\nPremier Clean & Seal",
  },
  {
    key: "follow-up-after-call",
    name: "Follow-up after call",
    subject: "Good to speak today -- {prospectName}",
    body:
      "Hi {firstName},\n\nThanks for your time on the phone today. As promised, here's a little more about how we work: we reseal baths, showers and basins room by room, usually 6-10 bathrooms a day per operative, with photos before and after for your records.\n\nHappy to arrange a visit whenever suits.\n\nKind regards,\n{ownerName}\nPremier Clean & Seal",
  },
  {
    key: "after-site-visit",
    name: "After site visit",
    subject: "Following our visit to {prospectName}",
    body:
      "Hi {firstName},\n\nThank you for showing me round {prospectName}. I'll send over a written quote shortly, priced per room so you can phase the work however suits your occupancy.\n\nIf anything comes up in the meantime, just reply to this email.\n\nKind regards,\n{ownerName}\nPremier Clean & Seal",
  },
];

/** Settings JSON -> a usable list: falls back to the defaults, drops broken entries, keys made unique. */
export function normaliseOutreachTemplates(value: unknown): OutreachTemplate[] {
  if (!Array.isArray(value)) return defaultOutreachTemplates;
  const seen = new Set<string>();
  const out: OutreachTemplate[] = [];
  for (const v of value) {
    if (!v || typeof v !== "object") continue;
    const t = v as Record<string, unknown>;
    const name = typeof t.name === "string" ? t.name.trim() : "";
    const subject = typeof t.subject === "string" ? t.subject : "";
    const body = typeof t.body === "string" ? t.body : "";
    if (!name || !body.trim()) continue;
    let key = typeof t.key === "string" && t.key.trim() ? t.key.trim() : slug(name);
    while (seen.has(key)) key = `${key}-2`;
    seen.add(key);
    out.push({ key, name, subject, body });
  }
  return out.length ? out : defaultOutreachTemplates;
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "template";
}

export type TemplateData = { contactName: string | null; prospectName: string; rooms: number | null; ownerName: string | null };

/**
 * Fills {contactName} {firstName} {prospectName} {rooms} {ownerName}. A
 * missing value reads naturally rather than leaving a gap: no contact ->
 * "there" ("Hi there,"), no rooms -> "your", no owner -> "Premier Clean &
 * Seal". Unknown placeholders are left as typed so a typo is visible.
 */
export function renderOutreachTemplate(template: string, d: TemplateData): string {
  const first = d.contactName?.trim().split(/\s+/)[0] ?? "";
  const map: Record<string, string> = {
    contactName: d.contactName?.trim() || "there",
    firstName: first || "there",
    prospectName: d.prospectName,
    rooms: d.rooms != null && d.rooms > 0 ? String(d.rooms) : "your",
    ownerName: d.ownerName?.trim() || "Premier Clean & Seal",
  };
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in map ? map[k] : m));
}

/** Placeholders in a template that aren't known (shown as a warning in Settings). */
export function unknownPlaceholders(template: string): string[] {
  const known = new Set<string>(OUTREACH_PLACEHOLDERS);
  return Array.from(new Set(Array.from(template.matchAll(/\{(\w+)\}/g), (m) => m[1]).filter((k) => !known.has(k))));
}

/**
 * mailto: link with subject and body. Encoded with encodeURIComponent (so
 * spaces are %20, not "+", which mail apps would show literally) and line
 * breaks as %0D%0A, which is what RFC 6068 asks for.
 */
export function mailtoHref(to: string | null, subject: string, body: string): string {
  const enc = (s: string) => encodeURIComponent(s.replace(/\r?\n/g, "\r\n"));
  return `mailto:${to ? encodeURIComponent(to).replace(/%40/g, "@") : ""}?subject=${enc(subject)}&body=${enc(body)}`;
}

/** Some mail apps refuse very long mailto: links -- over this, "Open in email" warns to use Copy instead. */
export const MAILTO_SAFE_LENGTH = 1800;

export type WeeklyTargets = { emails: number | null; calls: number | null; conversations: number | null; visits: number | null; converted: number | null };
export const weeklyTargetKeys = ["emails", "calls", "conversations", "visits", "converted"] as const;
export const weeklyTargetLabels: Record<(typeof weeklyTargetKeys)[number], string> = {
  emails: "Emails",
  calls: "Calls",
  conversations: "Conversations",
  visits: "Visits booked",
  converted: "Converted",
};

export function normaliseWeeklyTargets(value: unknown): WeeklyTargets {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x > 0 && x < 10000 ? x : null);
  return { emails: n(v.emails), calls: n(v.calls), conversations: n(v.conversations), visits: n(v.visits), converted: n(v.converted) };
}
