// Phase 4A, sections 2-3 -- lead source and referral partner rules. Pure
// (no DB, no Next, no imports): safe in Client Components (the Source
// picker, the public form) and proven by scripts/check-lead-source.mjs.

export const leadSourceKinds = [
  "REFERRAL_PARTNER",
  "CUSTOMER_REFERRAL",
  "REPEAT",
  "WEBSITE",
  "GOOGLE",
  "SOCIAL",
  "OUTREACH",
  "TENDER",
  "OTHER",
] as const;
export type LeadSourceKind = (typeof leadSourceKinds)[number];

/** What each kind means, shown next to the owner's own source name in Settings. */
export const leadSourceKindLabels: Record<LeadSourceKind, string> = {
  REFERRAL_PARTNER: "Trade referral (partner)",
  CUSTOMER_REFERRAL: "Customer referral",
  REPEAT: "Repeat customer",
  WEBSITE: "Website form",
  GOOGLE: "Google search / Maps",
  SOCIAL: "Social media",
  OUTREACH: "Our outreach",
  TENDER: "Tender / portal",
  OTHER: "Other",
};

export const partnerTrades = ["PLUMBER", "TILER", "BATHROOM_FITTER", "KITCHEN_FITTER", "FLOORING", "BUILDER", "LETTING_AGENT", "PROPERTY_MANAGER", "OTHER"] as const;
export type PartnerTrade = (typeof partnerTrades)[number];
export const partnerTradeLabels: Record<PartnerTrade, string> = {
  PLUMBER: "Plumber",
  TILER: "Tiler",
  BATHROOM_FITTER: "Bathroom fitter",
  KITCHEN_FITTER: "Kitchen fitter",
  FLOORING: "Flooring fitter",
  BUILDER: "Builder",
  LETTING_AGENT: "Letting agent",
  PROPERTY_MANAGER: "Property manager",
  OTHER: "Other",
};

export const partnerStatuses = ["ACTIVE", "PROSPECT", "INACTIVE"] as const;
export type PartnerStatus = (typeof partnerStatuses)[number];
export const partnerStatusLabels: Record<PartnerStatus, string> = { ACTIVE: "Active", PROSPECT: "Prospect", INACTIVE: "Inactive" };

export const partnerActivityKinds = ["CALL", "VISIT", "MESSAGE", "NOTE"] as const;
export type PartnerActivityKind = (typeof partnerActivityKinds)[number];
export const partnerActivityKindLabels: Record<PartnerActivityKind, string> = { CALL: "Call", VISIT: "Visit", MESSAGE: "Message", NOTE: "Note" };

// ------------------------------------------------- public "How did you hear about us?"

export const publicHeardOptions = ["TRADESPERSON", "FRIEND", "GOOGLE", "SOCIAL", "USED_BEFORE", "OTHER"] as const;
export type PublicHeardOption = (typeof publicHeardOptions)[number];

/** Customer-friendly wording on the public form -- never the internal source names. */
export const publicHeardLabels: Record<PublicHeardOption, string> = {
  TRADESPERSON: "Recommended by a tradesperson",
  FRIEND: "Recommended by a friend",
  GOOGLE: "Google",
  SOCIAL: "Social media",
  USED_BEFORE: "Used you before",
  OTHER: "Other",
};

/**
 * Which lead source KIND a public answer lands on. Nothing chosen = the
 * website form itself. A tradesperson's name is kept as text only -- the app
 * never guesses which partner it means.
 */
export function publicHeardToKind(answer: PublicHeardOption | null | undefined): LeadSourceKind {
  switch (answer) {
    case "TRADESPERSON":
      return "REFERRAL_PARTNER";
    case "FRIEND":
      return "CUSTOMER_REFERRAL";
    case "GOOGLE":
      return "GOOGLE";
    case "SOCIAL":
      return "SOCIAL";
    case "USED_BEFORE":
      return "REPEAT";
    case "OTHER":
      return "OTHER";
    default:
      return "WEBSITE";
  }
}

/** The active source of a kind with the lowest sort order (the owner may have more than one per kind). */
export function pickSourceForKind<T extends { id: string; kind: string; active: boolean; sortOrder: number }>(sources: T[], kind: LeadSourceKind): T | null {
  return sources.filter((s) => s.kind === kind && s.active).sort((a, b) => a.sortOrder - b.sortOrder)[0] ?? null;
}

// ------------------------------------------------- AI intake suggestion

/**
 * A SUGGESTION only (shown on an enquiry with no source yet; never saved by
 * itself and never picks a partner): a few plain phrases in the
 * description that say where the customer came from.
 */
export function suggestLeadSourceKind(description: string | null | undefined): LeadSourceKind | null {
  const t = (description ?? "").toLowerCase();
  if (!t) return null;
  if (/\b(my|our|the)\s+(plumber|tiler|bathroom fitter|kitchen fitter|fitter|builder|flooring (?:fitter|guy|man)|letting agent|landlord'?s agent)\b/.test(t) && /\b(recommend|recommended|suggested|referred|passed on|gave me your)\b/.test(t)) return "REFERRAL_PARTNER";
  if (/\b(plumber|tiler|fitter|builder)\b.*\b(recommend|recommended|referred|suggested)\b|\b(recommend|recommended|referred|suggested)\b.*\b(plumber|tiler|fitter|builder)\b/.test(t)) return "REFERRAL_PARTNER";
  if (/\b(friend|neighbou?r|family|colleague|sister|brother|mum|dad)\b.*\b(recommend|recommended|referred|suggested|used you)\b|\b(recommended|referred)\b.*\b(friend|neighbou?r)\b/.test(t)) return "CUSTOMER_REFERRAL";
  if (/\b(used you before|you did (?:my|our)|you (?:sealed|resealed|did) .* (?:last|before)|again\b.*\b(?:last time|before))\b/.test(t)) return "REPEAT";
  if (/\bgoogle\b/.test(t)) return "GOOGLE";
  if (/\b(facebook|instagram|tiktok|nextdoor|social media)\b/.test(t)) return "SOCIAL";
  if (/\b(tender|portal|framework|itt|rfq)\b/.test(t)) return "TENDER";
  return null;
}

// ------------------------------------------------- gone-quiet partners

const DAY_MS = 86_400_000;

/**
 * An ACTIVE partner has "gone quiet" when their last referral (or, with
 * none yet, the day they were added) is more than `days` days ago.
 */
export function isQuietPartner(p: { status: string; lastReferralAt: Date | null; createdAt: Date }, now: Date, days: number): boolean {
  if (p.status !== "ACTIVE" || days <= 0) return false;
  const since = p.lastReferralAt ?? p.createdAt;
  return now.getTime() - since.getTime() > days * DAY_MS;
}

/** "3 months" / "6 weeks" / "45 days" -- for "no referrals for ..." wording. */
export function quietPeriodLabel(days: number): string {
  if (days >= 60 && days % 30 === 0) return `${days / 30} months`;
  if (days >= 28 && days % 7 === 0) return `${days / 7} weeks`;
  return `${days} days`;
}
