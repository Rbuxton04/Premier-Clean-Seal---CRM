// Standalone proof of src/lib/chaser-math.ts (Phase 2A, section 5) --
// pure, no DB/Next imports, safe with bare node.
// Run with: node scripts/check-chasers.mjs
import { stepDateFor, isStepDue, nextChaserStepToSend, renderChaserMergeFields } from "../src/lib/chaser-math.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const DEFAULT_STEPS = [
  { offsetDays: -3, subject: "Heads up", body: "..." },
  { offsetDays: 1, subject: "Overdue", body: "..." },
  { offsetDays: 7, subject: "Overdue 7", body: "..." },
  { offsetDays: 14, subject: "Overdue 14", body: "..." },
];
const dueDate = new Date(2026, 5, 15); // 15 June

// --- stepDateFor / isStepDue -------------------------------------------
check("stepDateFor: -3 offset lands 3 days before the due date", stepDateFor(dueDate, -3).getDate() === 12, stepDateFor(dueDate, -3).getDate());
check("stepDateFor: +1 offset lands 1 day after the due date", stepDateFor(dueDate, 1).getDate() === 16, stepDateFor(dueDate, 1).getDate());

check("isStepDue: the -3 step is due 3 days before the due date (today = that day)", isStepDue(dueDate, -3, new Date(2026, 5, 12)) === true, "expected true");
check("isStepDue: the -3 step is NOT due 4 days before (too early)", isStepDue(dueDate, -3, new Date(2026, 5, 11)) === false, "expected false");
check("isStepDue: a step is still due any time AFTER its own date, not just exactly on it", isStepDue(dueDate, 1, new Date(2026, 5, 30)) === true, "expected true");

// --- nextChaserStepToSend ------------------------------------------------
check(
  "nothing due yet (today is well before the due date)",
  nextChaserStepToSend(dueDate, new Date(2026, 5, 1), DEFAULT_STEPS, []) === null,
  "expected null"
);
{
  const step = nextChaserStepToSend(dueDate, new Date(2026, 5, 12), DEFAULT_STEPS, []);
  check("exactly on the -3 heads-up date: that step is selected", step?.offsetDays === -3, JSON.stringify(step));
}
{
  // Several steps are overdue at once (the cron missed some days) -- the
  // FURTHEST-overdue unsent one wins, not the earliest.
  const step = nextChaserStepToSend(dueDate, new Date(2026, 6, 1), DEFAULT_STEPS, []); // 1 July -- 16 days after due
  check("multiple steps overdue at once: the furthest (14-day) one is picked", step?.offsetDays === 14, JSON.stringify(step));
}
{
  // The 14-day step was already sent -- the next furthest unsent one (7) is picked instead.
  const step = nextChaserStepToSend(dueDate, new Date(2026, 6, 1), DEFAULT_STEPS, [14]);
  check("the already-sent step is skipped; the next furthest unsent one is picked", step?.offsetDays === 7, JSON.stringify(step));
}
{
  // Every due step has already been sent -- nothing more to do.
  const step = nextChaserStepToSend(dueDate, new Date(2026, 6, 1), DEFAULT_STEPS, [-3, 1, 7, 14]);
  check("every due step already sent: null (no re-send)", step === null, JSON.stringify(step));
}

// --- renderChaserMergeFields -----------------------------------------------
{
  const rendered = renderChaserMergeFields("Hi {name}, invoice {invoiceNumber} for {amount} is due.", {
    name: "Sarah", invoiceNumber: "#I-0042", amount: "£150.00",
  });
  check("merge fields substitute correctly", rendered === "Hi Sarah, invoice #I-0042 for £150.00 is due.", rendered);
}
{
  const rendered = renderChaserMergeFields("Hi {name}, your {unknownField} is odd.", { name: "Sarah" });
  check("an unknown key is left as the literal placeholder, not silently dropped", rendered === "Hi Sarah, your {unknownField} is odd.", rendered);
}

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
