// Standalone proof of the invoice line item backfill (Phase 2A, section 2
// migration 20261202100000_add_invoice_line_items) -- mirrors the
// migration's own SQL reconciliation logic in plain JS against this
// project's actual seed data (prisma/seed.ts's two invoices, #I-0001 on
// job4 and #I-0002 on job7), plus synthetic cases covering a no-job
// invoice and a genuinely non-reconciling one, and reports counts of
// each backfill outcome as the brief asks.
// Run with: node scripts/check-invoice-line-backfill.mjs

function backfillLines(invoice, job) {
  if (!job || job.price - job.depositPaid !== invoice.subtotal) {
    return { outcome: "fallback", lines: [{ description: "Invoice total", total: invoice.subtotal }] };
  }
  const lines = [{ description: `Job price — ${job.jobNumber}`, total: job.price }];
  if (job.depositPaid > 0) {
    lines.push({ description: "Less: deposit paid", total: -job.depositPaid });
  }
  return { outcome: job.depositPaid > 0 ? "two-line" : "one-line-no-deposit", lines };
}

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
function close(a, b, tol = 0.01) {
  return Math.abs(a - b) <= tol;
}

// --- The project's own real seed data ---------------------------------
const cases = [
  {
    label: "#I-0001 (seed data, job4)",
    invoice: { subtotal: 100 },
    job: { jobNumber: "#J-0004", price: 150, depositPaid: 50 },
  },
  {
    label: "#I-0002 (seed data, job7)",
    invoice: { subtotal: 240 },
    job: { jobNumber: "#J-0007", price: 340, depositPaid: 100 },
  },
  // Synthetic: a job with no deposit at all -- still reconciles, just one line.
  {
    label: "synthetic: job with no deposit",
    invoice: { subtotal: 200 },
    job: { jobNumber: "#J-0099", price: 200, depositPaid: 0 },
  },
  // Synthetic: an invoice with no job at all (no creation path produces
  // this today, but the migration must still handle it).
  {
    label: "synthetic: invoice with no job",
    invoice: { subtotal: 75 },
    job: null,
  },
  // Synthetic: a job whose price/deposit genuinely don't reconcile to the
  // invoice's stored subtotal (not expected from this app's own data, but
  // the fallback must still produce a correct, balanced single line).
  {
    label: "synthetic: non-reconciling job",
    invoice: { subtotal: 999 },
    job: { jobNumber: "#J-0100", price: 150, depositPaid: 50 },
  },
];

const counts = { "two-line": 0, "one-line-no-deposit": 0, fallback: 0 };

for (const c of cases) {
  const result = backfillLines(c.invoice, c.job);
  counts[result.outcome]++;
  const linesTotal = result.lines.reduce((sum, l) => sum + l.total, 0);
  check(`${c.label}: lines reconcile to the stored subtotal (${c.invoice.subtotal})`, close(linesTotal, c.invoice.subtotal), `lines sum to ${linesTotal}`);
}

check("seed data: both real invoices reconcile as two-line (job price + deposit deduction)", counts["two-line"] >= 2, JSON.stringify(counts));
check("synthetic no-job case correctly falls back to a single line", counts.fallback >= 2, JSON.stringify(counts));

console.log("\nBackfill outcome counts across this test data:");
console.log(`  Two-line (job price + deposit deduction): ${counts["two-line"]}`);
console.log(`  One-line, no deposit taken:                ${counts["one-line-no-deposit"]}`);
console.log(`  Fallback (single line = subtotal):         ${counts.fallback}`);

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
