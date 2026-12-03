"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import Link from "next/link";
import { CloudRain, Copy, MoreHorizontal, MoveRight } from "lucide-react";
import { jobStatusBlockClass } from "@/validators/job";
import type { CalendarBookingItem, CalendarUnscheduledJob, CalendarWeek } from "@/services/booking.service";
import { isRainLikely, type CalendarWeather, type DailyForecast } from "@/services/weather.service";
import { weatherIcon } from "@/lib/weather-icons";
import { initials } from "@/lib/crew-booking";
import { addBookingAction, moveBookingAction, removeBookingAction, shiftJobAction, type BookingActionResult } from "../jobs/booking-actions";
import { sectorBlockClass, sectorShortLabels, type Sector } from "@/lib/sector";

// Phase 3, section 2 -- one card per operative-day (JobBooking). Drag
// moves that one operative-day; Alt/Option-drag copies it; the card menu
// (also the touch route) offers copy / move by tapping a cell, moving the
// whole job by N working days, and removing the day. TBC bookings sit in
// the "To be confirmed" row. Everything warns but never blocks.

type ColourMode = "status" | "sector";
const COLOUR_MODE_STORAGE_KEY = "pcs_calendar_colour_mode";
const TBC = "__tbc";

type PickMode = { bookingId: string; mode: "copy" | "move"; label: string } | null;

function blockClassFor(job: { status: string; sector: Sector }, colourMode: ColourMode) {
  return colourMode === "sector" ? sectorBlockClass[job.sector] : jobStatusBlockClass[job.status as keyof typeof jobStatusBlockClass] ?? "";
}

function dayHeading(d: string) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

function RainNote({ forecast, isExternal }: { forecast?: DailyForecast; isExternal: boolean | null }) {
  if (!isRainLikely(forecast)) return null;
  return (
    <p
      className={`mt-1 flex items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium ${
        isExternal ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200" : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
      }`}
    >
      <CloudRain className="h-3 w-3 shrink-0" />
      {isExternal ? "Rain forecast — external job at risk" : "Rain likely"}
    </p>
  );
}

function BookingCard({
  booking,
  forecast,
  colourMode,
  onMenu,
  overlay,
  readOnly,
}: {
  booking: CalendarBookingItem;
  forecast?: DailyForecast;
  colourMode: ColourMode;
  onMenu?: (b: CalendarBookingItem) => void;
  overlay?: boolean;
  readOnly?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `bk:${booking.id}`, disabled: overlay || readOnly });
  const job = booking.job;
  const others = booking.crew.filter((c) => c.id !== booking.userId);
  return (
    <div ref={overlay ? undefined : setNodeRef} {...(overlay ? {} : listeners)} {...(overlay ? {} : attributes)} className={isDragging ? "opacity-40" : ""}>
      <div className={`relative rounded-md border px-2 py-1.5 text-xs shadow-sm ${blockClassFor(job, colourMode)}`}>
        <div className="flex items-start justify-between gap-1">
          <Link href={`/jobs/${job.id}`} className="cursor-grab font-medium hover:underline active:cursor-grabbing">
            {colourMode === "sector" && <span className="mr-1 opacity-70">{sectorShortLabels[job.sector]}</span>}
            {job.jobNumber}
          </Link>
          <span className="flex shrink-0 items-center gap-1">
            {forecast && (
              <span className="text-[10px] opacity-80" title={`${Math.round(forecast.temperatureMaxC)}°C max`}>
                {weatherIcon(forecast.weatherCode)} {Math.round(forecast.temperatureMaxC)}°
              </span>
            )}
            {onMenu && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onMenu(booking)}
                className="rounded p-0.5 hover:bg-black/10 [@media(pointer:coarse)]:p-1.5"
                aria-label={`Options for ${job.jobNumber} on ${dayHeading(booking.date)}`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        </div>
        <p className="truncate">{job.customer.name}</p>
        <p className="text-[10px] opacity-80">
          {booking.of > 1 ? `Day ${booking.day} of ${booking.of}` : "1 day"}
          {booking.startTime ? ` · ${booking.startTime}${booking.endTime ? `–${booking.endTime}` : ""}` : ""}
        </p>
        {others.length > 0 && (
          <p className="truncate text-[10px] opacity-80" title={`With ${others.map((o) => o.name).join(", ")}`}>
            With {others.map((o) => initials(o.name)).join(" ")}
          </p>
        )}
        {job.property && <p className="truncate text-[10px] opacity-80">{job.property.postcode}</p>}
        <RainNote forecast={forecast} isExternal={job.isExternal} />
      </div>
    </div>
  );
}

function TrayJob({ job, colourMode, overlay, readOnly }: { job: CalendarUnscheduledJob; colourMode: ColourMode; overlay?: boolean; readOnly?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `job:${job.id}`, disabled: overlay || readOnly });
  return (
    <div ref={overlay ? undefined : setNodeRef} {...(overlay ? {} : listeners)} {...(overlay ? {} : attributes)} className={isDragging ? "opacity-40" : ""}>
      <Link href={`/jobs/${job.id}`} className={`block cursor-grab rounded-md border px-2 py-1.5 text-xs shadow-sm active:cursor-grabbing ${blockClassFor(job, colourMode)}`}>
        <p className="font-medium">
          {colourMode === "sector" && <span className="mr-1 opacity-70">{sectorShortLabels[job.sector]}</span>}
          {job.jobNumber}
        </p>
        <p className="truncate">{job.customer.name}</p>
        {job.property && <p className="truncate text-[10px] opacity-80">{job.property.postcode}</p>}
      </Link>
    </div>
  );
}

function Cell({
  rowId,
  date,
  shade,
  label,
  pickMode,
  onPick,
  children,
}: {
  rowId: string;
  date: string;
  shade: boolean;
  label: string | null;
  pickMode: PickMode;
  onPick: (rowId: string, date: string) => void;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `cell:${rowId}:${date}` });
  return (
    <div
      ref={setNodeRef}
      className={`min-h-[70px] space-y-1 rounded-md border border-dashed p-1.5 ${isOver ? "bg-accent" : shade ? "bg-muted/60 [background-image:repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(60,34,99,0.06)_6px,rgba(60,34,99,0.06)_12px)]" : ""}`}
    >
      {label && <p className="text-[10px] font-medium text-muted-foreground">{label}</p>}
      {children}
      {pickMode && (
        <button
          type="button"
          onClick={() => onPick(rowId, date)}
          className="w-full rounded border border-brand-plum px-1 py-1 text-[10px] font-medium text-brand-plum hover:bg-brand-plum hover:text-white [@media(pointer:coarse)]:py-2"
        >
          {pickMode.mode === "copy" ? "Copy here" : "Move here"}
        </button>
      )}
    </div>
  );
}

function Tray({ jobs, colourMode, readOnly }: { jobs: CalendarUnscheduledJob[]; colourMode: ColourMode; readOnly: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: "tray" });
  return (
    <div ref={setNodeRef} className={`min-h-[120px] space-y-2 rounded-lg border p-2 ${isOver ? "bg-accent" : "bg-muted/30"}`}>
      {jobs.length === 0 ? (
        <p className="p-2 text-xs text-muted-foreground">Nothing unscheduled.</p>
      ) : (
        jobs.map((j) => <TrayJob key={j.id} job={j} colourMode={colourMode} readOnly={readOnly} />)
      )}
      {!readOnly && <p className="px-1 text-[10px] text-muted-foreground">Drop a day here to remove it from the job.</p>}
    </div>
  );
}

export function CalendarBoard({ days, week, weather, canEdit }: { days: string[]; week: CalendarWeek; weather: CalendarWeather; canEdit: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [bookings, setBookings] = useState<CalendarBookingItem[]>(week.bookings);
  useEffect(() => setBookings(week.bookings), [week.bookings]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [result, setResult] = useState<BookingActionResult | null>(null);
  const [menuFor, setMenuFor] = useState<CalendarBookingItem | null>(null);
  const [pickMode, setPickMode] = useState<PickMode>(null);
  const altRef = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const [colourMode, setColourMode] = useState<ColourMode>("status");
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(COLOUR_MODE_STORAGE_KEY);
      if (stored === "status" || stored === "sector") setColourMode(stored);
    } catch {
      // Storage unavailable -- colour-by just defaults to status for this session.
    }
  }, []);
  function chooseColourMode(mode: ColourMode) {
    setColourMode(mode);
    try {
      window.localStorage.setItem(COLOUR_MODE_STORAGE_KEY, mode);
    } catch {
      // Not fatal -- the choice still applies for this session.
    }
  }

  // Alt/Option held at drop time = copy instead of move.
  useEffect(() => {
    const down = (e: KeyboardEvent) => { altRef.current = e.altKey; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", down);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", down); };
  }, []);

  function run(fn: () => Promise<BookingActionResult>) {
    startTransition(async () => {
      const r = await fn();
      setResult(r);
      router.refresh();
    });
  }

  const userForRow = (rowId: string) => (rowId === TBC ? null : rowId);

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
    const ev = e.activatorEvent as PointerEvent | undefined;
    altRef.current = !!ev?.altKey;
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const dragId = String(active.id);
    const overId = String(over.id);
    const copy = altRef.current;

    if (dragId.startsWith("bk:")) {
      const bookingId = dragId.slice(3);
      if (overId === "tray") {
        setBookings((prev) => prev.filter((b) => b.id !== bookingId));
        run(() => removeBookingAction(bookingId));
        return;
      }
      if (overId.startsWith("cell:")) {
        const [, rowId, date] = overId.split(":");
        const userId = userForRow(rowId);
        const b = bookings.find((x) => x.id === bookingId);
        if (!b || (b.date === date && b.userId === userId && !copy)) return;
        if (!copy) setBookings((prev) => prev.map((x) => (x.id === bookingId ? { ...x, date, userId } : x)));
        run(() => moveBookingAction({ bookingId, date, userId, copy }));
      }
      return;
    }

    if (dragId.startsWith("job:") && overId.startsWith("cell:")) {
      const jobId = dragId.slice(4);
      const [, rowId, date] = overId.split(":");
      run(() => addBookingAction({ jobId, date, userId: userForRow(rowId) }));
    }
  }

  function onPick(rowId: string, date: string) {
    if (!pickMode) return;
    const { bookingId, mode } = pickMode;
    setPickMode(null);
    run(() => moveBookingAction({ bookingId, date, userId: userForRow(rowId), copy: mode === "copy" }));
  }

  function shiftWholeJob(b: CalendarBookingItem) {
    setMenuFor(null);
    const raw = window.prompt(`Move every day of ${b.job.jobNumber} by how many working days? (negative = earlier)`, "1");
    if (raw == null) return;
    const n = Number(raw);
    if (!Number.isInteger(n) || n === 0) { setResult({ ok: false, message: "Enter a whole number of working days, e.g. 2 or -1.", warnings: [] }); return; }
    run(() => shiftJobAction({ jobId: b.jobId, days: n }));
  }

  const activeBooking = activeId?.startsWith("bk:") ? bookings.find((b) => b.id === activeId.slice(3)) : undefined;
  const activeJob = activeId?.startsWith("job:") ? week.unscheduled.find((j) => j.id === activeId.slice(4)) : undefined;
  const forecastFor = (b: CalendarBookingItem) => weather.jobForecastByJobDate?.[b.jobId]?.[b.date] ?? (weather.jobForecastByJobDate ? undefined : weather.jobForecastByJobId[b.jobId]);
  const absenceLabel = (userId: string, date: string) => {
    const a = week.absences.find((x) => x.userId === userId && x.startDate <= date && date <= x.endDate);
    return a ? (a.kind === "HOLIDAY" ? "Holiday" : a.kind === "TRAINING" ? "Training" : "Unavailable") : null;
  };
  const rows: Array<{ id: string; name: string }> = [{ id: TBC, name: "To be confirmed" }, ...week.operatives];

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted-foreground">Colour by:</span>
        {(["status", "sector"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => chooseColourMode(mode)}
            className={`rounded-full border px-2.5 py-1 font-medium capitalize transition-colors ${
              colourMode === mode ? "border-brand-plum bg-brand-plum text-white" : "text-muted-foreground hover:bg-accent"
            }`}
          >
            {mode}
          </button>
        ))}
        {canEdit && <span className="ml-2 text-muted-foreground">Drag a card to move that operative-day; hold Alt/Option to copy it. Use the ⋯ menu on touch screens.</span>}
        {pending && <span className="text-muted-foreground">Saving…</span>}
      </div>

      {result && (
        <div role="status" className={`mb-3 flex items-start justify-between gap-2 rounded-md border p-2 text-sm ${result.ok ? (result.warnings.length ? "border-amber-300 bg-amber-50 dark:bg-amber-900/20" : "border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20") : "border-red-300 bg-red-50 dark:bg-red-900/20"}`}>
          <div>
            <p className="font-medium">{result.message}</p>
            {result.warnings.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            )}
          </div>
          <button type="button" className="text-xs underline" onClick={() => setResult(null)}>Dismiss</button>
        </div>
      )}

      {pickMode && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-md border border-brand-plum bg-brand-plum/5 p-2 text-sm">
          <span>{pickMode.mode === "copy" ? "Copy" : "Move"} {pickMode.label}: tap &quot;{pickMode.mode === "copy" ? "Copy here" : "Move here"}&quot; in a cell.</span>
          <button type="button" className="text-xs underline" onClick={() => setPickMode(null)}>Cancel</button>
        </div>
      )}

      {menuFor && (
        <div role="dialog" aria-label={`Options for ${menuFor.job.jobNumber}`} className="fixed inset-0 z-[60] flex items-end justify-center bg-black/30 p-4 sm:items-center" onClick={() => setMenuFor(null)}>
          <div className="w-full max-w-sm space-y-1 rounded-lg bg-background p-3 shadow-lg" onClick={(e) => e.stopPropagation()}>
            <p className="px-2 pb-1 text-sm font-semibold">
              {menuFor.job.jobNumber} · {dayHeading(menuFor.date)} · {menuFor.crew.find((c) => c.id === menuFor.userId)?.name ?? "TBC"}
            </p>
            {[
              { label: "Copy this day to…", icon: Copy, onClick: () => { setPickMode({ bookingId: menuFor.id, mode: "copy", label: `${menuFor.job.jobNumber} (${dayHeading(menuFor.date)})` }); setMenuFor(null); } },
              { label: "Move this day to…", icon: MoveRight, onClick: () => { setPickMode({ bookingId: menuFor.id, mode: "move", label: `${menuFor.job.jobNumber} (${dayHeading(menuFor.date)})` }); setMenuFor(null); } },
              { label: "Move whole job by N working days…", icon: MoveRight, onClick: () => shiftWholeJob(menuFor) },
            ].map((item) => (
              <button key={item.label} type="button" onClick={item.onClick} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent [@media(pointer:coarse)]:py-3">
                <item.icon className="h-4 w-4" /> {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => { const id = menuFor.id; setMenuFor(null); setBookings((p) => p.filter((b) => b.id !== id)); run(() => removeBookingAction(id)); }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm text-red-700 hover:bg-red-50 [@media(pointer:coarse)]:py-3"
            >
              Remove this operative-day
            </button>
            <Link href={`/jobs/${menuFor.jobId}`} className="block rounded-md px-2 py-2 text-sm text-primary hover:bg-accent [@media(pointer:coarse)]:py-3">Open job (Crew &amp; days)</Link>
            <button type="button" onClick={() => setMenuFor(null)} className="w-full rounded-md border px-2 py-2 text-sm">Close</button>
          </div>
        </div>
      )}

      {/* See the grid-cols-1 / min-w-0 note in git history: they stop the page itself scrolling sideways on a phone. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_1fr]">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold">Unscheduled</h3>
          <Tray jobs={week.unscheduled} colourMode={colourMode} readOnly={!canEdit} />
        </div>

        <div className="min-w-0 overflow-x-auto">
          {week.operatives.length === 0 && (
            <p className="mb-2 text-sm text-muted-foreground">No operatives yet: tick &quot;On the tools&quot; for staff on Settings → Staff.</p>
          )}
          <div className="grid gap-2" style={{ gridTemplateColumns: `150px repeat(${days.length}, minmax(140px, 1fr))` }}>
            <div className="sticky left-0 z-10 -mr-2 min-w-[150px] flex-shrink-0 border-r bg-background pr-2 text-[10px] text-muted-foreground">
              Booked / available operative-days this week
            </div>
            {days.map((d) => {
              const areaForecast = weather.areaForecastByDate[d];
              const nw = week.nonWorking[d];
              return (
                <div key={d} className={`rounded text-center text-xs font-medium ${nw ? "bg-muted/60 text-muted-foreground" : "text-muted-foreground"}`}>
                  <div>{dayHeading(d)}</div>
                  {nw && nw.startsWith("Bank holiday") && <div className="truncate px-1 text-[10px] font-normal" title={nw}>{nw}</div>}
                  {areaForecast && (
                    <div className="text-xs font-normal opacity-80">
                      {weatherIcon(areaForecast.weatherCode)} {Math.round(areaForecast.temperatureMaxC)}°C
                    </div>
                  )}
                </div>
              );
            })}

            {rows.map((row) => {
              const counts = row.id === TBC ? null : week.rowCounts[row.id];
              const tbcInView = row.id === TBC ? bookings.filter((b) => !b.userId && days.includes(b.date)).length : 0;
              return (
                <div key={row.id} className="contents">
                  <div className={`sticky left-0 z-10 -mr-2 flex min-w-[150px] flex-shrink-0 flex-col justify-center border-r bg-background pr-2 text-sm font-medium ${row.id === TBC ? "italic text-muted-foreground" : ""}`}>
                    <span className="truncate">{row.name}</span>
                    {counts && (
                      <span className={`text-[10px] font-normal ${counts.booked > counts.available ? "text-amber-700" : "text-muted-foreground"}`}>
                        {counts.booked} / {counts.available} days
                      </span>
                    )}
                    {row.id === TBC && <span className="text-[10px] font-normal not-italic">{tbcInView} unassigned</span>}
                  </div>
                  {days.map((d) => {
                    const userId = userForRow(row.id);
                    const cellBookings = bookings.filter((b) => b.date === d && b.userId === userId);
                    const nw = week.nonWorking[d] ? (week.nonWorking[d].startsWith("Bank holiday") ? "Bank holiday" : "Non-working day") : null;
                    const label = row.id === TBC ? null : absenceLabel(row.id, d) ?? nw;
                    return (
                      <Cell key={`${row.id}-${d}`} rowId={row.id} date={d} shade={!!(label ?? nw)} label={label} pickMode={pickMode} onPick={onPick}>
                        {cellBookings.map((b) => (
                          <BookingCard key={b.id} booking={b} forecast={forecastFor(b)} colourMode={colourMode} onMenu={canEdit ? setMenuFor : undefined} readOnly={!canEdit} />
                        ))}
                      </Cell>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <DragOverlay>
        {activeBooking ? <BookingCard booking={activeBooking} colourMode={colourMode} overlay /> : activeJob ? <TrayJob job={activeJob} colourMode={colourMode} overlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}
