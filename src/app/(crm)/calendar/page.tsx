import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { getCalendarWeek, type CalendarWeek } from "@/services/booking.service";
import { getCalendarWeather, type CalendarWeather, type WeatherJobInput } from "@/services/weather.service";
import { CalendarBoard } from "./calendar-board";
import { dateToUkWallTime } from "@/lib/crew-booking";
import type { Sector } from "@prisma/client";
import { SectorFilterNotice } from "@/components/sector-filter-notice";
import { getSectorFilter } from "@/lib/sector-filter";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const EMPTY_WEATHER: CalendarWeather = { areaForecastByDate: {}, jobForecastByJobId: {} };

// Dates are UTC midnights throughout, so the ISO date string never slips a
// day whatever timezone the server runs in. "Today" is the UK date.
function getMonday(d: Date): Date {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() + (day === 0 ? -6 : 1 - day));
  return date;
}

function ukToday(): Date {
  return new Date(`${dateToUkWallTime(new Date()).date}T00:00:00.000Z`);
}

function toISODate(d: Date) {
  return d.toISOString().slice(0, 10);
}

async function loadCalendar(weekStart: Date, sector?: Sector): Promise<{ week: CalendarWeek | null; dbOnline: boolean }> {
  try {
    return { week: await getCalendarWeek(toISODate(weekStart), sector), dbOnline: true };
  } catch (err) {
    console.error("Calendar load failed:", err);
    return { week: null, dbOnline: false };
  }
}

/** Weather is purely informational — any failure here just hides the layer, never the calendar itself. */
async function loadWeather(dateISOs: string[], week: CalendarWeek): Promise<CalendarWeather> {
  try {
    // One weather input per booked job (its own location); the per-date map covers every day of a multi-day job.
    const seen = new Map<string, WeatherJobInput>();
    for (const b of week.bookings) {
      if (!seen.has(b.jobId)) seen.set(b.jobId, { id: b.jobId, scheduledStart: new Date(`${b.date}T12:00:00Z`), property: b.job.property });
    }
    return await getCalendarWeather(dateISOs, Array.from(seen.values()));
  } catch {
    return EMPTY_WEATHER;
  }
}

export default async function CalendarPage({ searchParams }: { searchParams: { week?: string; weekends?: string } }) {
  const includeWeekends = searchParams.weekends === "1";
  const parsed = searchParams.week && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week) ? new Date(`${searchParams.week}T00:00:00.000Z`) : null;
  const anchor = parsed && !Number.isNaN(parsed.getTime()) ? parsed : ukToday();
  const weekStart = getMonday(anchor);
  const daysInView = includeWeekends ? 7 : 5;

  const days = Array.from({ length: daysInView }, (_, i) => {
    const d = new Date(weekStart);
    d.setUTCDate(d.getUTCDate() + i);
    return d;
  });

  const prevWeek = new Date(weekStart);
  prevWeek.setUTCDate(prevWeek.getUTCDate() - 7);
  const nextWeek = new Date(weekStart);
  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
  const thisWeek = getMonday(ukToday());

  const sectorFilter = await getSectorFilter();
  const canEdit = hasAnyRole(await getCurrentUser(), ["ADMIN", "OFFICE"]);
  const { week, dbOnline } = await loadCalendar(weekStart, sectorFilter ?? undefined);
  const weather = week ? await loadWeather(days.map(toISODate), week) : EMPTY_WEATHER;
  const weekendParam = includeWeekends ? "&weekends=1" : "";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Calendar</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <SectorFilterNotice sector={sectorFilter} />
      </div>

      {!dbOnline && (
        <Badge variant="warning">
          Database not connected — set DATABASE_URL, then run: npx prisma migrate dev &amp;&amp; npm run db:seed
        </Badge>
      )}

      {dbOnline && week && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link
                href={`/calendar?week=${toISODate(prevWeek)}${weekendParam}`}
                className="flex items-center justify-center rounded-md border p-1.5 hover:bg-accent [@media(pointer:coarse)]:p-3"
                aria-label="Previous week"
              >
                <ChevronLeft className="h-4 w-4" />
              </Link>
              <Link href={`/calendar?week=${toISODate(thisWeek)}${weekendParam}`} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent">
                This week
              </Link>
              <Link
                href={`/calendar?week=${toISODate(nextWeek)}${weekendParam}`}
                className="flex items-center justify-center rounded-md border p-1.5 hover:bg-accent [@media(pointer:coarse)]:p-3"
                aria-label="Next week"
              >
                <ChevronRight className="h-4 w-4" />
              </Link>
              <span className="text-sm font-medium">
                {days[0].toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })} –{" "}
                {days[days.length - 1].toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}
              </span>
            </div>
            <Link
              href={`/calendar?week=${toISODate(weekStart)}${includeWeekends ? "" : "&weekends=1"}`}
              className="rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-accent"
            >
              {includeWeekends ? "Hide weekends" : "Show weekends"}
            </Link>
          </div>

          <CalendarBoard days={days.map(toISODate)} week={week} weather={weather} canEdit={canEdit} />
        </>
      )}
    </div>
  );
}
