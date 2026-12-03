// Phase 2A, section 5 -- which overdue-chaser step (if any) should fire
// today, and rendering its merge fields. Pure, no DB/Next imports, tested
// standalone in scripts/check-chasers.mjs.

export type ChaserStep = { offsetDays: number; subject: string; body: string };

/** The calendar date a step falls on: the invoice's due date plus that step's offset (negative = before the due date). */
export function stepDateFor(dueDate: Date, offsetDays: number): Date {
  const d = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
  d.setDate(d.getDate() + offsetDays);
  return d;
}

function stripTime(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole calendar days are compared, not times -- a step due "today" is due as soon as today starts. */
export function isStepDue(dueDate: Date, offsetDays: number, today: Date): boolean {
  return stripTime(stepDateFor(dueDate, offsetDays)) <= stripTime(today);
}

/**
 * At most one step per invoice per run: if more than one step is due and
 * unsent (the cron missed a day, or several offsets landed close
 * together), the FURTHEST-overdue one wins -- sending the earliest
 * superseded step after missing days would just be stale. Returns null
 * when nothing new is due.
 */
export function nextChaserStepToSend(dueDate: Date, today: Date, steps: ChaserStep[], alreadySentOffsets: number[]): ChaserStep | null {
  const due = steps.filter((s) => isStepDue(dueDate, s.offsetDays, today) && !alreadySentOffsets.includes(s.offsetDays));
  if (due.length === 0) return null;
  return due.reduce((latest, s) => (s.offsetDays > latest.offsetDays ? s : latest));
}

/** {key} tokens only -- an unknown key is left as-is rather than silently dropped, so a typo in a custom template is visible, not swallowed. */
export function renderChaserMergeFields(template: string, data: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in data ? data[key] : match));
}
