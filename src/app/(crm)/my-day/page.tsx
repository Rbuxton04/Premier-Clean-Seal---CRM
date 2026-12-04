import Link from "next/link";
import { ChevronLeft, ChevronRight, Sun } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { addDays, isIsoDate } from "@/lib/crew-capacity";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { getMyDay } from "@/services/my-day.service";
import { MyDayCardView } from "./my-day-card";
import { getSnoozeOptions, listAssignees, listMyDayFollowUps } from "@/services/follow-up.service";
import { FollowUpRow } from "@/components/follow-ups/follow-up-row";

export const dynamic = "force-dynamic";

// Phase 3, section 5 -- the operative's phone view: today's jobs, in start
// order, with everything needed on site. Start/Finish only for today.

function heading(d: string, today: string): string {
  if (d === today) return "Today";
  if (d === addDays(today, -1)) return "Yesterday";
  if (d === addDays(today, 1)) return "Tomorrow";
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
}

function relLabel(d: string, today: string): string {
  if (d === today) return "Today";
  if (d === addDays(today, -1)) return "Yesterday";
  if (d === addDays(today, 1)) return "Tomorrow";
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export default async function MyDayPage({ searchParams }: { searchParams: { date?: string } }) {
  const user = await getCurrentUser();
  const today = dateToUkWallTime(new Date()).date;
  const date = searchParams.date && isIsoDate(searchParams.date) ? searchParams.date : today;
  if (!user) return <p className="p-4 text-sm">Please sign in.</p>;
  const [day, followUps, snoozeOptions, assignees] = await Promise.all([
    getMyDay(user.id, date),
    // Phase 4A, section 1 -- the user's own follow-ups due this day (today: plus anything overdue).
    listMyDayFollowUps(user.id, date).catch(() => []),
    getSnoozeOptions(),
    listAssignees(),
  ]);
  const prev = addDays(date, -1);
  const next = addDays(date, 1);

  return (
    <div className="mx-auto w-full max-w-lg space-y-4 pb-16">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={`/my-day?date=${prev}`}
          className="flex h-12 min-w-[3rem] items-center justify-center gap-1 rounded-lg border px-3 text-sm font-medium hover:bg-accent"
          aria-label={`Previous day (${relLabel(prev, today)})`}
        >
          <ChevronLeft className="h-5 w-5" /> <span className="hidden min-[400px]:inline">{relLabel(prev, today)}</span>
        </Link>
        <div className="min-w-0 text-center">
          <h1 className="font-display text-xl font-semibold tracking-tight">{heading(date, today)}</h1>
          <p className="text-xs text-muted-foreground">
            {new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" })}
          </p>
        </div>
        <Link
          href={`/my-day?date=${next}`}
          className="flex h-12 min-w-[3rem] items-center justify-center gap-1 rounded-lg border px-3 text-sm font-medium hover:bg-accent"
          aria-label={`Next day (${relLabel(next, today)})`}
        >
          <span className="hidden min-[400px]:inline">{relLabel(next, today)}</span> <ChevronRight className="h-5 w-5" />
        </Link>
      </div>
      {date !== today && (
        <p className="text-center">
          <Link href="/my-day" className="text-sm font-medium text-primary underline">Back to today</Link>
        </p>
      )}

      {day.banners.map((b) => (
        <div key={b} role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          {b}
        </div>
      ))}

      {day.cards.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <Sun className="mx-auto mb-2 h-8 w-8 text-brand-plum" aria-hidden />
          <p className="font-medium">Nothing booked {date === today ? "today" : "this day"}</p>
          <p className="mt-1 text-sm text-muted-foreground">Check with the office if you were expecting a job.</p>
        </div>
      ) : (
        <ol className="space-y-4">
          {day.cards.map((c) => (
            <li key={c.bookingId}>
              <MyDayCardView card={c} isToday={date === today} workingDayHours={day.workingDayHours} />
            </li>
          ))}
        </ol>
      )}

      {followUps.length > 0 && (
        <section aria-labelledby="my-day-follow-ups" className="space-y-2">
          <h2 id="my-day-follow-ups" className="font-display text-base font-semibold">
            Your follow-ups <span className="rounded-full bg-brand-plum/10 px-2 text-xs font-semibold text-brand-plum">{followUps.length}</span>
          </h2>
          <ul className="space-y-2">
            {followUps.map((f) => (
              <li key={f.id}>
                <FollowUpRow item={f} today={today} snoozeOptions={snoozeOptions} assignees={assignees} meId={user.id} canEdit compact />
              </li>
            ))}
          </ul>
          <p className="text-center text-xs"><Link href="/follow-ups?scope=mine" className="text-primary underline">All your follow-ups</Link></p>
        </section>
      )}
    </div>
  );
}
