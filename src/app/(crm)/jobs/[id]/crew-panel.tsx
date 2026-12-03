"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarPlus, Star, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { JobCrewView } from "@/services/booking.service";
import {
  addBookingAction, addRunAction, removeBookingAction, sameCrewAction, setDayTimesAction, setLeadAction, shiftJobAction,
  unscheduleJobAction, type BookingActionResult,
} from "../booking-actions";

function dayLabel(d: string) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** "2 operatives × 3 days = 6 man-days" when the crew is the same every day, else the plain total. */
function summary(view: JobCrewView): string {
  const { named, tbc, days } = view.totals;
  if (days === 0) return "No days booked yet";
  const perDay = view.days.map((d) => d.bookings.filter((b) => b.userId).length);
  const uniform = perDay.every((n) => n === perDay[0]) && perDay[0] > 0;
  const md = `${named} man-day${named === 1 ? "" : "s"}`;
  const base = uniform
    ? `${perDay[0]} operative${perDay[0] === 1 ? "" : "s"} × ${days} day${days === 1 ? "" : "s"} = ${md}`
    : `${md} over ${days} day${days === 1 ? "" : "s"}`;
  return tbc ? `${base} + ${tbc} to be confirmed` : base;
}

export function CrewPanel({ view, canEdit }: { view: JobCrewView; canEdit: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<BookingActionResult | null>(null);
  const [runStart, setRunStart] = useState(view.days[view.days.length - 1]?.date ?? view.nextWorkingDay);
  const [runCount, setRunCount] = useState(view.days.length ? 1 : 3);
  const [shiftBy, setShiftBy] = useState(1);
  const bookedIds = Array.from(new Set(view.days.flatMap((d) => d.bookings.map((b) => b.userId).filter((u): u is string => !!u))));
  const [crew, setCrew] = useState<string[]>(bookedIds.length ? bookedIds : view.leadUserId ? [view.leadUserId] : []);
  const nameOf = (id: string | null) => (id ? view.operatives.find((o) => o.id === id)?.name ?? "Former operative" : "TBC");

  function run(fn: () => Promise<BookingActionResult>) {
    startTransition(async () => {
      const r = await fn();
      setResult(r);
      router.refresh();
    });
  }

  function toggleCrew(id: string) {
    setCrew((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Users className="h-4 w-4 text-brand-plum" aria-hidden /> {summary(view)}
      </p>

      {result && (
        <div role="status" className={`rounded-md border p-2 text-sm ${result.ok ? (result.warnings.length ? "border-amber-300 bg-amber-50 dark:bg-amber-900/20" : "border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20") : "border-red-300 bg-red-50 dark:bg-red-900/20"}`}>
          <p className="font-medium">{result.message}</p>
          {result.warnings.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {result.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
        </div>
      )}

      {view.days.length === 0 ? (
        <p className="text-sm text-muted-foreground">Not scheduled. Add days below, or drag the job onto the calendar.</p>
      ) : (
        <ul className="space-y-2">
          {view.days.map((d) => {
            const first = d.bookings[0];
            const unbooked = view.operatives.filter((o) => !d.bookings.some((b) => b.userId === o.id));
            return (
              <li key={d.date} className="rounded-md border p-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    {dayLabel(d.date)} <span className="font-normal text-muted-foreground">· Day {d.day} of {d.of}</span>
                  </p>
                  {canEdit ? (
                    <form
                      className="flex items-center gap-1 text-xs"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        run(() => setDayTimesAction({ jobId: view.jobId, date: d.date, startTime: (f.get("start") as string) || null, endTime: (f.get("end") as string) || null }));
                      }}
                    >
                      <label className="sr-only" htmlFor={`start-${d.date}`}>Start time</label>
                      <Input id={`start-${d.date}`} name="start" type="time" defaultValue={first?.startTime ?? ""} className="h-8 w-[6.5rem] text-xs" />
                      <span aria-hidden>–</span>
                      <label className="sr-only" htmlFor={`end-${d.date}`}>Finish time</label>
                      <Input id={`end-${d.date}`} name="end" type="time" defaultValue={first?.endTime ?? ""} className="h-8 w-[6.5rem] text-xs" />
                      <Button type="submit" size="sm" variant="outline" disabled={pending} className="h-8 px-2 text-xs">Save</Button>
                    </form>
                  ) : (
                    first?.startTime && <span className="text-xs text-muted-foreground">{first.startTime}{first.endTime ? `–${first.endTime}` : ""}</span>
                  )}
                </div>
                {d.dayWarnings.map((w) => (
                  <p key={w} className="mt-1 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3" aria-hidden /> {w}
                  </p>
                ))}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {d.bookings.map((b) => (
                    <span
                      key={b.id}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${b.userId ? "bg-brand-plum/10" : "border-dashed text-muted-foreground"} ${b.warnings.length ? "border-amber-400" : ""}`}
                      title={b.warnings.join("; ") || undefined}
                    >
                      {b.userId && b.userId === view.leadUserId && <Star className="h-3 w-3 fill-current text-brand-plum" aria-label="Lead" />}
                      {b.userName ?? nameOf(b.userId)}
                      {b.warnings.length > 0 && <AlertTriangle className="h-3 w-3 text-amber-600" aria-label={b.warnings.join("; ")} />}
                      {canEdit && (
                        <button
                          type="button"
                          className="ml-0.5 rounded-full p-0.5 hover:bg-accent [@media(pointer:coarse)]:p-1.5"
                          aria-label={`Remove ${b.userName ?? "TBC"} from ${dayLabel(d.date)}`}
                          disabled={pending}
                          onClick={() => run(() => removeBookingAction(b.id))}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {canEdit && (
                    <Select
                      aria-label={`Add an operative on ${dayLabel(d.date)}`}
                      className="h-7 w-auto py-0 text-xs [@media(pointer:coarse)]:h-10"
                      value=""
                      disabled={pending}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (!v) return;
                        run(() => addBookingAction({ jobId: view.jobId, date: d.date, userId: v === "__tbc" ? null : v }));
                      }}
                    >
                      <option value="">+ operative</option>
                      {unbooked.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                      <option value="__tbc">To be confirmed</option>
                    </Select>
                  )}
                </div>
                {d.bookings.flatMap((b) => b.warnings.map((w) => <p key={`${b.id}-${w}`} className="mt-1 text-xs text-amber-700 dark:text-amber-300">{w}</p>))}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <div className="space-y-4 border-t pt-4">
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Crew</legend>
            <div className="flex flex-wrap gap-1.5">
              {view.operatives.length === 0 && <p className="text-xs text-muted-foreground">No operatives yet: tick "On the tools" on Settings → Staff.</p>}
              {view.operatives.map((o) => (
                <label key={o.id} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs [@media(pointer:coarse)]:py-2 ${crew.includes(o.id) ? "border-brand-plum bg-brand-plum text-white" : ""}`}>
                  <input type="checkbox" className="sr-only" checked={crew.includes(o.id)} onChange={() => toggleCrew(o.id)} />
                  {o.name}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Used by &quot;Add days&quot; and &quot;Same crew every day&quot;. None ticked = to be confirmed.</p>
          </fieldset>

          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => addRunAction({ jobId: view.jobId, start: runStart, count: runCount, userIds: crew }));
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="run-count">Working days</Label>
              <Input id="run-count" type="number" min={1} max={60} value={runCount} onChange={(e) => setRunCount(Number(e.target.value) || 1)} className="w-20" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="run-start">from</Label>
              <Input id="run-start" type="date" value={runStart} onChange={(e) => setRunStart(e.target.value)} required />
            </div>
            <Button type="submit" size="sm" disabled={pending || !runStart}>
              <CalendarPlus className="h-3.5 w-3.5" /> Add {runCount} day{runCount === 1 ? "" : "s"} from {runStart ? dayLabel(runStart) : "…"}
            </Button>
          </form>

          {view.days.length > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => sameCrewAction({ jobId: view.jobId, userIds: crew }))}>
                Same crew every day
              </Button>
              {bookedIds.length > 0 && (
                <div className="space-y-1">
                  <Label htmlFor="lead">Lead</Label>
                  <Select
                    id="lead"
                    value={view.leadUserId && bookedIds.includes(view.leadUserId) ? view.leadUserId : ""}
                    disabled={pending}
                    onChange={(e) => e.target.value && run(() => setLeadAction({ jobId: view.jobId, userId: e.target.value }))}
                    className="w-auto"
                  >
                    {!view.leadUserId && <option value="">Choose…</option>}
                    {bookedIds.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
                  </Select>
                </div>
              )}
              <div className="flex items-end gap-1">
                <div className="space-y-1">
                  <Label htmlFor="shift-by">Move whole job by</Label>
                  <Input id="shift-by" type="number" min={1} max={260} value={shiftBy} onChange={(e) => setShiftBy(Math.max(1, Number(e.target.value) || 1))} className="w-20" />
                </div>
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => shiftJobAction({ jobId: view.jobId, days: -shiftBy }))}>Earlier</Button>
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => shiftJobAction({ jobId: view.jobId, days: shiftBy }))}>Later</Button>
                <span className="pb-2 text-xs text-muted-foreground">working days</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => { if (window.confirm("Remove every booked day and move this job back to unscheduled?")) run(() => unscheduleJobAction(view.jobId)); }}
              >
                Unschedule
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">Warnings (days off, other jobs, bank holidays, non-working days) never stop a booking.</p>
        </div>
      )}
    </div>
  );
}
