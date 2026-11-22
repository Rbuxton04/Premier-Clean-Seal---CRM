"use client";

import { useEffect, useState } from "react";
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
import { CloudRain } from "lucide-react";
import { jobStatusBlockClass } from "@/validators/job";
import type { CalendarJobItem, TechnicianOption } from "@/services/job.service";
import { isRainLikely, type CalendarWeather, type DailyForecast } from "@/services/weather.service";
import { weatherIcon } from "@/lib/weather-icons";
import { scheduleJobAction } from "../jobs/actions";
import { sectorBlockClass, sectorShortLabels } from "@/lib/sector";

type ColourMode = "status" | "sector";
const COLOUR_MODE_STORAGE_KEY = "pcs_calendar_colour_mode";

function dateKey(d: Date | string) {
  return new Date(d).toISOString().slice(0, 10);
}
function sameDay(a: Date | string, b: Date) {
  return dateKey(a) === dateKey(b);
}

function JobBlock({ job, forecast, compact, colourMode = "status" }: { job: CalendarJobItem; forecast?: DailyForecast; compact?: boolean; colourMode?: ColourMode }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: job.id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 50, position: "relative" as const } : undefined;
  const rainy = isRainLikely(forecast);
  const blockClass = colourMode === "sector" ? sectorBlockClass[job.sector] : jobStatusBlockClass[job.status as keyof typeof jobStatusBlockClass] ?? "";

  return (
    <div ref={setNodeRef} style={style} {...listeners} {...attributes} className={isDragging ? "opacity-40" : ""}>
      <Link
        href={`/jobs/${job.id}`}
        className={`block cursor-grab rounded-md border px-2 py-1.5 text-xs shadow-sm active:cursor-grabbing ${blockClass}`}
      >
        <div className="flex items-start justify-between gap-1">
          <p className="font-medium">
            {colourMode === "sector" && <span className="mr-1 opacity-70">{sectorShortLabels[job.sector]}</span>}
            {job.jobNumber}
          </p>
          {forecast && (
            <span className="shrink-0 text-[10px] opacity-80" title={`${Math.round(forecast.temperatureMaxC)}°C max`}>
              {weatherIcon(forecast.weatherCode)} {Math.round(forecast.temperatureMaxC)}°
            </span>
          )}
        </div>
        <p className="truncate">{job.customer.name}</p>
        {!compact && job.scheduledStart && job.scheduledEnd && (
          <p className="text-[10px] opacity-80">
            {new Date(job.scheduledStart).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}–
            {new Date(job.scheduledEnd).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </p>
        )}
        {job.property && <p className="truncate text-[10px] opacity-80">{job.property.postcode}</p>}
        {rainy && (
          <p
            className={`mt-1 flex items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium ${
              job.isExternal
                ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"
                : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
            }`}
          >
            <CloudRain className="h-3 w-3 shrink-0" />
            {job.isExternal ? "Rain forecast — external job at risk" : "Rain likely"}
          </p>
        )}
      </Link>
    </div>
  );
}

function Cell({
  technicianId,
  date,
  jobs,
  jobForecastByJobId,
  colourMode,
}: {
  technicianId: string;
  date: Date;
  jobs: CalendarJobItem[];
  jobForecastByJobId: Record<string, DailyForecast>;
  colourMode: ColourMode;
}) {
  const id = `cell:${technicianId}:${dateKey(date)}`;
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={`min-h-[70px] space-y-1 rounded-md border border-dashed p-1.5 ${isOver ? "bg-accent" : ""}`}>
      {jobs.map((j) => <JobBlock key={j.id} job={j} forecast={jobForecastByJobId[j.id]} colourMode={colourMode} />)}
    </div>
  );
}

function Tray({ jobs, colourMode }: { jobs: CalendarJobItem[]; colourMode: ColourMode }) {
  const { setNodeRef, isOver } = useDroppable({ id: "tray" });
  return (
    <div ref={setNodeRef} className={`min-h-[120px] space-y-2 rounded-lg border p-2 ${isOver ? "bg-accent" : "bg-muted/30"}`}>
      {jobs.length === 0 ? (
        <p className="p-2 text-xs text-muted-foreground">Nothing unscheduled.</p>
      ) : (
        jobs.map((j) => <JobBlock key={j.id} job={j} compact colourMode={colourMode} />)
      )}
    </div>
  );
}

export function CalendarBoard({
  days,
  technicians,
  scheduled,
  unscheduled,
  weather,
}: {
  days: Date[];
  technicians: TechnicianOption[];
  scheduled: CalendarJobItem[];
  unscheduled: CalendarJobItem[];
  weather: CalendarWeather;
}) {
  const [jobs, setJobs] = useState<Record<string, CalendarJobItem>>(() =>
    Object.fromEntries([...scheduled, ...unscheduled].map((j) => [j.id, j]))
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // Colour-by choice (Sector Phase 1, section 4) -- remembered per browser,
  // not per drawing/org, same "localStorage, wrapped in try/catch" pattern
  // used throughout the Drawings workspace.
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

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const jobId = String(active.id);
    const overId = String(over.id);

    if (overId === "tray") {
      setJobs((prev) => ({ ...prev, [jobId]: { ...prev[jobId], scheduledStart: null, scheduledEnd: null, technicianId: null } }));
      scheduleJobAction(jobId, null, null).catch(() => {
        // Best-effort — a page refresh will reconcile state if this ever fails.
      });
      return;
    }

    if (overId.startsWith("cell:")) {
      const [, technicianId, dateISO] = overId.split(":");
      setJobs((prev) => {
        const current = prev[jobId];
        const start = new Date(dateISO);
        start.setHours(9, 0, 0, 0);
        return { ...prev, [jobId]: { ...current, technicianId, scheduledStart: start } };
      });
      scheduleJobAction(jobId, technicianId, dateISO).catch(() => {
        // Best-effort — a page refresh will reconcile state if this ever fails.
      });
    }
  }

  const unscheduledJobs = Object.values(jobs).filter((j) => !j.scheduledStart || !j.technicianId);

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      {/* grid-cols-1 (rather than leaving the base case to fall back to an
          implicit column) is load-bearing: an implicit column sizes with
          `auto`, whose max is the content's max-content width, so it can
          stretch past this container's own width once available width gets
          tight -- at that point the PAGE ends up scrolling horizontally
          instead of the inner overflow-x-auto div, which drags the sticky
          technician column along with it since it's only pinned relative to
          that inner div. grid-cols-1 forces minmax(0,1fr) tracks instead,
          which never grow past available space. min-w-0 on both items below
          is the belt-and-braces companion fix: it stops their own
          min-content size from forcing the track wider than available
          space, same failure mode, opposite (minimum vs maximum) direction. */}
      <div className="mb-3 flex items-center gap-1.5 text-xs">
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
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_1fr]">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold">Unscheduled</h3>
          <Tray jobs={unscheduledJobs} colourMode={colourMode} />
        </div>

        <div className="min-w-0 overflow-x-auto">
          {technicians.length === 0 ? (
            <p className="text-sm text-muted-foreground">No technicians yet — seed sample staff or add one via Settings.</p>
          ) : (
            <div className="grid gap-2" style={{ gridTemplateColumns: `140px repeat(${days.length}, minmax(140px, 1fr))` }}>
              {/* Corner + technician-name cells are sticky to the left so they stay
                  visible while the day columns scroll sideways on a phone. The
                  -mr-2/pr-2 pair extends the sticky box across the grid's own
                  gap-2 gutter (which sticky positioning otherwise leaves as a
                  thin strip content can show through), while keeping the text
                  in the same visual position. z-10 sits above scrolling cell
                  content but below a dragged job block (z-50) and the drag
                  overlay, so dragging in/out from under the sticky column still
                  reads correctly. */}
              <div className="sticky left-0 z-10 -mr-2 min-w-[140px] flex-shrink-0 border-r bg-background pr-2" />
              {days.map((d) => {
                const areaForecast = weather.areaForecastByDate[dateKey(d)];
                return (
                  <div key={dateKey(d)} className="text-center text-xs font-medium text-muted-foreground">
                    <div>{d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</div>
                    {areaForecast && (
                      <div className="text-xs font-normal opacity-80">
                        {weatherIcon(areaForecast.weatherCode)} {Math.round(areaForecast.temperatureMaxC)}°C
                      </div>
                    )}
                  </div>
                );
              })}

              {technicians.map((tech) => (
                <div key={tech.id} className="contents">
                  <div className="sticky left-0 z-10 -mr-2 flex min-w-[140px] flex-shrink-0 items-center border-r bg-background pr-2 text-sm font-medium">
                    {tech.name}
                  </div>
                  {days.map((d) => {
                    const dayJobs = Object.values(jobs).filter(
                      (j) => j.technicianId === tech.id && j.scheduledStart && sameDay(j.scheduledStart, d)
                    );
                    return (
                      <Cell
                        key={`${tech.id}-${dateKey(d)}`}
                        technicianId={tech.id}
                        date={d}
                        jobs={dayJobs}
                        jobForecastByJobId={weather.jobForecastByJobId}
                        colourMode={colourMode}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <DragOverlay>{activeId && jobs[activeId] ? <JobBlock job={jobs[activeId]} colourMode={colourMode} /> : null}</DragOverlay>
    </DndContext>
  );
}
