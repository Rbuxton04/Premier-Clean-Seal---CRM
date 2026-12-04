// Standalone proof of src/lib/lead-source.ts and src/lib/work-source-math.ts
// (Phase 4A, sections 2-3) -- public "How did you hear about us?" mapping,
// the AI-intake source suggestion, gone-quiet partners, and the per-partner
// referral stats (enquiries, quotes sent, won, value, win rate).
// Run with: node --experimental-strip-types scripts/check-lead-source.mjs
import { publicHeardToKind, pickSourceForKind, suggestLeadSourceKind, isQuietPartner, quietPeriodLabel } from "../src/lib/lead-source.ts";
import { statsFor, groupStats, isSent, isWon } from "../src/lib/work-source-math.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

// Public form mapping
check("tradesperson -> REFERRAL_PARTNER", publicHeardToKind("TRADESPERSON") === "REFERRAL_PARTNER", "");
check("friend -> CUSTOMER_REFERRAL", publicHeardToKind("FRIEND") === "CUSTOMER_REFERRAL", "");
check("used before -> REPEAT", publicHeardToKind("USED_BEFORE") === "REPEAT", "");
check("google -> GOOGLE, social -> SOCIAL, other -> OTHER", publicHeardToKind("GOOGLE") === "GOOGLE" && publicHeardToKind("SOCIAL") === "SOCIAL" && publicHeardToKind("OTHER") === "OTHER", "");
check("nothing chosen -> WEBSITE", publicHeardToKind(undefined) === "WEBSITE" && publicHeardToKind(null) === "WEBSITE", "");

const sources = [
  { id: "w2", kind: "WEBSITE", active: true, sortOrder: 50 },
  { id: "w1", kind: "WEBSITE", active: true, sortOrder: 40 },
  { id: "wx", kind: "WEBSITE", active: false, sortOrder: 1 },
];
check("pickSourceForKind: lowest sort order among active", pickSourceForKind(sources, "WEBSITE")?.id === "w1", JSON.stringify(pickSourceForKind(sources, "WEBSITE")));
check("pickSourceForKind: none of a kind -> null", pickSourceForKind(sources, "GOOGLE") === null, "");

// Suggestion (never a partner)
check("suggest: 'my plumber recommended you'", suggestLeadSourceKind("Hi, my plumber Dave recommended you for the shower") === "REFERRAL_PARTNER", suggestLeadSourceKind("Hi, my plumber Dave recommended you for the shower"));
check("suggest: 'recommended by our tiler'", suggestLeadSourceKind("You were recommended by our tiler") === "REFERRAL_PARTNER", suggestLeadSourceKind("You were recommended by our tiler"));
check("suggest: neighbour recommended", suggestLeadSourceKind("My neighbour recommended you") === "CUSTOMER_REFERRAL", suggestLeadSourceKind("My neighbour recommended you"));
check("suggest: found you on google", suggestLeadSourceKind("Found you on Google, need a reseal") === "GOOGLE", "");
check("suggest: facebook", suggestLeadSourceKind("Saw your post on Facebook") === "SOCIAL", "");
check("suggest: plain job description -> null", suggestLeadSourceKind("Mouldy silicone round the bath, please quote") === null, suggestLeadSourceKind("Mouldy silicone round the bath, please quote"));
check("suggest: empty -> null", suggestLeadSourceKind("") === null, "");

// Quiet partners (90 days)
const now = new Date("2026-12-04T09:00:00Z");
const d = (s) => new Date(`${s}T09:00:00Z`);
check("quiet: last referral 91 days ago", isQuietPartner({ status: "ACTIVE", lastReferralAt: d("2026-09-03"), createdAt: d("2025-01-01") }, now, 90), "");
check("not quiet: last referral 89 days ago", !isQuietPartner({ status: "ACTIVE", lastReferralAt: d("2026-09-06"), createdAt: d("2025-01-01") }, now, 90), "");
check("not quiet: never referred but added last month", !isQuietPartner({ status: "ACTIVE", lastReferralAt: null, createdAt: d("2026-11-01") }, now, 90), "");
check("quiet: never referred, added 6 months ago", isQuietPartner({ status: "ACTIVE", lastReferralAt: null, createdAt: d("2026-06-01") }, now, 90), "");
check("prospects and inactive partners are never 'quiet'", !isQuietPartner({ status: "PROSPECT", lastReferralAt: null, createdAt: d("2020-01-01") }, now, 90) && !isQuietPartner({ status: "INACTIVE", lastReferralAt: null, createdAt: d("2020-01-01") }, now, 90), "");
check("quietPeriodLabel 90 = 3 months", quietPeriodLabel(90) === "3 months", quietPeriodLabel(90));
check("quietPeriodLabel 45 = 45 days", quietPeriodLabel(45) === "45 days", quietPeriodLabel(45));

// Referral stats
const q = (o) => ({ id: Math.random().toString(36), status: "SENT", total: 0, deleted: false, lostReason: null, hadFollowUpCall: false, job: null, ...o });
check("draft is not sent", !isSent(q({ status: "DRAFT" })), "");
check("deleted is not sent", !isSent(q({ deleted: true })), "");
check("approved is won", isWon(q({ status: "APPROVED" })), "");
check("a job (not cancelled) makes it won", isWon(q({ status: "VIEWED", job: { status: "BOOKED", price: 100 } })), "");
check("cancelled job only -> not won", !isWon(q({ status: "SENT", job: { status: "CANCELLED", price: 100 } })), "");

// Partner A: 3 enquiries -> 3 quotes sent (1 draft extra), 2 won (one completed £480, one booked), 1 rejected.
const enquiries = [
  { id: "e1", createdAt: d("2026-10-01"), sourceKey: "ref", partnerKey: "A", quotes: [q({ status: "APPROVED", total: 576, job: { status: "COMPLETED", price: 480 } }), q({ status: "DRAFT", total: 999 })] },
  { id: "e2", createdAt: d("2026-11-15"), sourceKey: "ref", partnerKey: "A", quotes: [q({ status: "APPROVED", total: 300, job: { status: "BOOKED", price: 300 } })] },
  { id: "e3", createdAt: d("2026-11-20"), sourceKey: "ref", partnerKey: "A", quotes: [q({ status: "REJECTED", total: 1200, lostReason: "PRICE" })] },
  { id: "e4", createdAt: d("2026-11-21"), sourceKey: "ref", partnerKey: "B", quotes: [] },
  { id: "e5", createdAt: d("2026-11-22"), sourceKey: null, partnerKey: null, quotes: [q({ status: "SENT", total: 200 })] },
];
const a = statsFor(enquiries.filter((e) => e.partnerKey === "A"));
check("A: 3 enquiries", a.enquiries === 3, a.enquiries);
check("A: 3 quotes sent (draft excluded)", a.quotesSent === 3, a.quotesSent);
check("A: 2 won, win rate 66.7%", a.quotesWon === 2 && a.winRate === 66.7, `${a.quotesWon} ${a.winRate}`);
check("A: approved value 876, completed value 480 (one completed job)", a.approvedValue === 876 && a.completedValue === 480 && a.completedJobs === 1, JSON.stringify(a));
check("A: jobs won 2, average job value 480", a.jobsWon === 2 && a.avgJobValue === 480, JSON.stringify(a));
check("A: last referral = 20 Nov", a.lastEnquiryAt?.toISOString().slice(0, 10) === "2026-11-20", a.lastEnquiryAt);
const b = statsFor(enquiries.filter((e) => e.partnerKey === "B"));
check("B: 1 enquiry, nothing sent, win rate null", b.enquiries === 1 && b.quotesSent === 0 && b.winRate === null && b.avgJobValue === null, JSON.stringify(b));
const byPartner = groupStats(enquiries, (e) => e.partnerKey);
check("groupStats: A first (biggest completed value), unknown included as null", byPartner[0].key === "A" && byPartner.some((g) => g.key === null), JSON.stringify(byPartner.map((g) => g.key)));

if (failed) {
  console.log("\nSome checks FAILED.");
  process.exit(1);
}
console.log("\nAll lead source / partner checks passed.");
