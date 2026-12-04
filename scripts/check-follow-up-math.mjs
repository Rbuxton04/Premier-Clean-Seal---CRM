// Standalone proof of src/lib/follow-up-math.ts (Phase 4A, section 1) --
// the follow-up list's groups (Overdue / Today / This week / Later / Done),
// ordering ("mine first"), and the dashboard's overdue + today list.
// Run with: node --experimental-strip-types scripts/check-follow-up-math.mjs
import { followUpBucket, endOfWeek, groupFollowUps, dueTodayList, dueLabel, daysBetween, telHref } from "../src/lib/follow-up-math.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

// Today = Wed 9 Dec 2026.
const today = "2026-12-09";
check("endOfWeek Wed 9 = Sun 13", endOfWeek(today) === "2026-12-13", endOfWeek(today));
check("endOfWeek Sun 13 = Sun 13", endOfWeek("2026-12-13") === "2026-12-13", endOfWeek("2026-12-13"));
check("endOfWeek Mon 14 = Sun 20", endOfWeek("2026-12-14") === "2026-12-20", endOfWeek("2026-12-14"));

check("due yesterday -> overdue", followUpBucket("2026-12-08", today, false) === "overdue", "");
check("due today -> today", followUpBucket(today, today, false) === "today", "");
check("due Sun 13 -> this week", followUpBucket("2026-12-13", today, false) === "thisWeek", "");
check("due Mon 14 -> later", followUpBucket("2026-12-14", today, false) === "later", "");
check("completed overdue -> done", followUpBucket("2026-12-01", today, true) === "done", "");
check("on a Sunday, Monday is later", followUpBucket("2026-12-14", "2026-12-13", false) === "later", "");

const t = (h) => new Date(`2026-12-01T${String(h).padStart(2, "0")}:00:00Z`);
const items = [
  { id: "a", dueDate: "2026-12-09", completedAt: null, assignedToId: "other", createdAt: t(1) },
  { id: "b", dueDate: "2026-12-09", completedAt: null, assignedToId: "me", createdAt: t(2) },
  { id: "c", dueDate: "2026-12-07", completedAt: null, assignedToId: "other", createdAt: t(3) },
  { id: "d", dueDate: "2026-12-08", completedAt: null, assignedToId: "me", createdAt: t(4) },
  { id: "e", dueDate: "2026-12-11", completedAt: null, assignedToId: null, createdAt: t(5) },
  { id: "f", dueDate: "2027-01-04", completedAt: null, assignedToId: "me", createdAt: t(6) },
  { id: "g", dueDate: "2026-12-02", completedAt: new Date("2026-12-03T10:00:00Z"), assignedToId: "me", createdAt: t(7) },
  { id: "h", dueDate: "2026-12-02", completedAt: new Date("2026-12-05T10:00:00Z"), assignedToId: "me", createdAt: t(8) },
];
const g = groupFollowUps(items, today, "me");
const ids = (xs) => xs.map((x) => x.id).join(",");
check("overdue oldest first", ids(g.overdue) === "c,d", ids(g.overdue));
check("today: mine first on the same date", ids(g.today) === "b,a", ids(g.today));
check("this week", ids(g.thisWeek) === "e", ids(g.thisWeek));
check("later", ids(g.later) === "f", ids(g.later));
check("done: most recently completed first", ids(g.done) === "h,g", ids(g.done));

const card = dueTodayList(items, today, "me");
check("dashboard card: overdue + today only, mine first, then oldest due", ids(card) === "d,b,c,a", ids(card));
const anon = dueTodayList(items, today, null);
check("dashboard card with no viewer: just by due date", ids(anon) === "c,d,a,b", ids(anon));

check("dueLabel today", dueLabel(today, today) === "Due today", dueLabel(today, today));
check("dueLabel 1 day overdue", dueLabel("2026-12-08", today) === "1 day overdue", dueLabel("2026-12-08", today));
check("dueLabel 2 days overdue", dueLabel("2026-12-07", today) === "2 days overdue", dueLabel("2026-12-07", today));
check("dueLabel tomorrow", dueLabel("2026-12-10", today) === "Due tomorrow", dueLabel("2026-12-10", today));
check("dueLabel later", dueLabel("2026-12-14", today) === "Due Mon 14 Dec", dueLabel("2026-12-14", today));
check("daysBetween across a month end", daysBetween("2026-11-28", "2026-12-03") === 5, daysBetween("2026-11-28", "2026-12-03"));
check("telHref strips spaces", telHref("07700 900 123") === "tel:07700900123", telHref("07700 900 123"));
check("telHref keeps +44", telHref("+44 7700 900123") === "tel:+447700900123", telHref("+44 7700 900123"));
check("telHref rejects junk", telHref("n/a") === null && telHref(null) === null, "");

if (failed) {
  console.log("\nSome checks FAILED.");
  process.exit(1);
}
console.log("\nAll follow-up checks passed.");
