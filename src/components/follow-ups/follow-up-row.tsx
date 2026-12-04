"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clock, Pencil, Phone, Mail, MapPin, ListTodo, Trash2, RotateCcw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { dueLabel } from "@/lib/follow-up-math";
import { followUpKindLabels, followUpKinds, followUpSourceLabels } from "@/validators/follow-up";
import {
  completeFollowUpAction, deleteFollowUpAction, editFollowUpAction, reopenFollowUpAction, snoozeFollowUpAction, type FollowUpActionResult,
} from "@/app/(crm)/follow-ups/actions";
import type { FollowUpItem, SnoozeOption } from "@/services/follow-up.service";

// Phase 4A, section 1 -- one follow-up: tap-to-call, a link to the record,
// Done (optional outcome), Snooze (tomorrow / +3 working days / a date),
// Edit and Delete. Shared by /follow-ups, record pages, the dashboard card
// and My day.

const kindIcon = { CALL: Phone, EMAIL: Mail, VISIT: MapPin, OTHER: ListTodo } as const;

type Mode = null | "done" | "snooze" | "edit";

export function FollowUpRow({
  item,
  today,
  snoozeOptions,
  assignees,
  meId,
  canEdit,
  compact = false,
  showLink = true,
}: {
  item: FollowUpItem;
  today: string;
  snoozeOptions: SnoozeOption[];
  assignees: Array<{ id: string; name: string }>;
  meId: string | null;
  canEdit: boolean;
  compact?: boolean;
  showLink?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<Mode>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState("");
  const [snoozeDate, setSnoozeDate] = useState(snoozeOptions[1]?.date ?? today);
  const [edit, setEdit] = useState({ dueDate: item.dueDate, kind: item.kind, title: item.title, note: item.note ?? "", assignedToId: item.assignedToId ?? "" });
  const Icon = kindIcon[item.kind];
  const done = item.completedAt != null;
  const overdue = !done && item.dueDate < today;
  const mine = item.assignedToId != null && item.assignedToId === meId;

  function run(fn: () => Promise<FollowUpActionResult>) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setMode(null);
      router.refresh();
    });
  }

  return (
    <div className={cn("rounded-lg border bg-card p-3", done && "opacity-75")}>
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
            done ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" : overdue ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300" : "bg-brand-plum/10 text-brand-plum"
          )}
          aria-hidden
        >
          {done ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm font-medium", done && "line-through")}>{item.title}</p>
          <p className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span className={cn(overdue && "font-semibold text-red-700 dark:text-red-400")}>{done ? `Done ${item.completedAt ? new Date(item.completedAt).toLocaleDateString("en-GB") : ""}${item.completedByName ? ` by ${item.completedByName}` : ""}` : dueLabel(item.dueDate, today)}</span>
            <span>· {followUpKindLabels[item.kind]}</span>
            {!compact && item.source !== "MANUAL" && <span>· {followUpSourceLabels[item.source]}</span>}
            <span>· {item.assignedToName ? (mine ? "You" : item.assignedToName) : "Unassigned"}</span>
            {item.snoozedFrom && !done && <span>· snoozed from {new Date(`${item.snoozedFrom}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</span>}
          </p>
          {showLink && item.link && (
            <p className="mt-0.5 text-xs">
              <Link href={item.link.href} className="font-medium text-primary hover:underline">{item.link.label}</Link>
              {item.who && item.who !== item.link.label && <span className="text-muted-foreground"> · {item.who}</span>}
            </p>
          )}
          {item.note && !compact && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{item.note}</p>}
          {done && item.outcome && <p className="mt-1 whitespace-pre-wrap text-xs"><span className="font-medium">Outcome:</span> {item.outcome}</p>}
        </div>
        {item.phoneHref && !done && (
          <a
            href={item.phoneHref}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-brand-plum hover:bg-accent"
            aria-label={`Call ${item.who ?? ""} on ${item.phone ?? ""}`}
            title={item.phone ?? undefined}
          >
            <Phone className="h-4 w-4" />
          </a>
        )}
      </div>

      {canEdit && (
        <div className="mt-2 flex flex-wrap gap-2 pl-11">
          {done ? (
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(() => reopenFollowUpAction(item.id))}>
              <RotateCcw className="h-3.5 w-3.5" /> Reopen
            </Button>
          ) : (
            <>
              <Button type="button" size="sm" variant={mode === "done" ? "default" : "outline"} onClick={() => setMode(mode === "done" ? null : "done")} aria-expanded={mode === "done"}>
                <Check className="h-3.5 w-3.5" /> Done
              </Button>
              <Button type="button" size="sm" variant={mode === "snooze" ? "default" : "outline"} onClick={() => setMode(mode === "snooze" ? null : "snooze")} aria-expanded={mode === "snooze"}>
                <Clock className="h-3.5 w-3.5" /> Snooze
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setMode(mode === "edit" ? null : "edit")} aria-expanded={mode === "edit"}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
            </>
          )}
          {pending && <Loader2 className="h-4 w-4 animate-spin self-center text-muted-foreground" aria-label="Saving" />}
        </div>
      )}

      {mode === "done" && (
        <form
          className="mt-2 space-y-2 pl-11"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => completeFollowUpAction({ id: item.id, outcome }));
          }}
        >
          <label className="text-xs font-medium" htmlFor={`fu-outcome-${item.id}`}>Outcome (optional)</label>
          <Textarea id={`fu-outcome-${item.id}`} rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="e.g. Spoke to her -- going ahead in January" />
          <Button type="submit" size="sm" disabled={pending}><Check className="h-3.5 w-3.5" /> Mark done</Button>
        </form>
      )}

      {mode === "snooze" && (
        <div className="mt-2 space-y-2 pl-11">
          <div className="flex flex-wrap gap-2">
            {snoozeOptions.map((o) => (
              <Button key={o.label} type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => snoozeFollowUpAction({ id: item.id, to: o.date }))}>
                {o.label}
              </Button>
            ))}
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => snoozeFollowUpAction({ id: item.id, to: snoozeDate }));
            }}
          >
            <div>
              <label className="text-xs font-medium" htmlFor={`fu-snooze-${item.id}`}>Pick a date</label>
              <Input id={`fu-snooze-${item.id}`} type="date" min={today} value={snoozeDate} onChange={(e) => setSnoozeDate(e.target.value)} className="w-44" />
            </div>
            <Button type="submit" size="sm" disabled={pending || !snoozeDate}>Snooze</Button>
          </form>
        </div>
      )}

      {mode === "edit" && (
        <form
          className="mt-2 grid gap-2 pl-11 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => editFollowUpAction(item.id, { ...edit, note: edit.note || null, assignedToId: edit.assignedToId || null }));
          }}
        >
          <div className="sm:col-span-2">
            <label className="text-xs font-medium" htmlFor={`fu-title-${item.id}`}>What needs doing</label>
            <Input id={`fu-title-${item.id}`} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required maxLength={200} />
          </div>
          <div>
            <label className="text-xs font-medium" htmlFor={`fu-due-${item.id}`}>Due</label>
            <Input id={`fu-due-${item.id}`} type="date" value={edit.dueDate} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} required />
          </div>
          <div>
            <label className="text-xs font-medium" htmlFor={`fu-kind-${item.id}`}>Type</label>
            <Select id={`fu-kind-${item.id}`} value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as typeof edit.kind })}>
              {followUpKinds.map((k) => <option key={k} value={k}>{followUpKindLabels[k]}</option>)}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-medium" htmlFor={`fu-assign-${item.id}`}>Assigned to</label>
            <Select id={`fu-assign-${item.id}`} value={edit.assignedToId} onChange={(e) => setEdit({ ...edit, assignedToId: e.target.value })}>
              <option value="">Unassigned</option>
              {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-medium" htmlFor={`fu-note-${item.id}`}>Note</label>
            <Textarea id={`fu-note-${item.id}`} rows={2} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" size="sm" disabled={pending}>Save</Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-destructive"
              disabled={pending}
              onClick={() => {
                if (window.confirm("Delete this follow-up?")) run(() => deleteFollowUpAction(item.id));
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </div>
        </form>
      )}

      {error && <p role="alert" className="mt-2 pl-11 text-xs text-destructive">{error}</p>}
    </div>
  );
}
