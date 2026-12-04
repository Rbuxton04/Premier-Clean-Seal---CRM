import Link from "next/link";
import { ListTodo } from "lucide-react";
import type { FollowUpKind, FollowUpSource } from "@prisma/client";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth";
import { can, hasAnyRole, seesAllFollowUps } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { FOLLOW_UP_BUCKETS, followUpBucketLabels } from "@/lib/follow-up-math";
import { followUpKindLabels, followUpKinds, followUpSourceLabels, followUpSources } from "@/validators/follow-up";
import { getSnoozeOptions, listAssignees, listFollowUps, workingDaysFromToday } from "@/services/follow-up.service";
import { FollowUpRow } from "@/components/follow-ups/follow-up-row";
import { AddFollowUp } from "@/components/follow-ups/add-follow-up";

export const dynamic = "force-dynamic";

// Phase 4A, section 1 -- the shared follow-up list. Desk roles see everyone's
// (or just their own); technician-only users only ever see their own.

export default async function FollowUpsPage({ searchParams }: { searchParams: { scope?: string; kind?: string; source?: string } }) {
  const user = await getCurrentUser();
  if (!user) return <p className="p-4 text-sm">Please sign in.</p>;
  const allowedAll = seesAllFollowUps(user);
  const scope = allowedAll && searchParams.scope !== "mine" ? "everyone" : "mine";
  const kind = followUpKinds.find((k) => k === searchParams.kind) as FollowUpKind | undefined;
  const source = followUpSources.find((s) => s === searchParams.source) as FollowUpSource | undefined;

  const [{ groups, today }, assignees, snoozeOptions, defaultDate, canCreate, canUpdate] = await Promise.all([
    listFollowUps({ scope, kind, source }, user.id),
    listAssignees(),
    getSnoozeOptions(),
    workingDaysFromToday(3),
    can(user.roles, "followUps", "create"),
    can(user.roles, "followUps", "update"),
  ]);
  const manageAll = hasAnyRole(user, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES"]);
  const openCount = groups.overdue.length + groups.today.length + groups.thisWeek.length + groups.later.length;

  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { scope: scope === "mine" ? "mine" : undefined, kind, source, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const qs = p.toString();
    return `/follow-ups${qs ? `?${qs}` : ""}`;
  };
  const chip = (active: boolean) =>
    cn("inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium [@media(pointer:coarse)]:h-10", active ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent");

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Follow-ups</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 text-sm text-muted-foreground">
          Calls, emails and visits to make. {openCount} open{groups.overdue.length > 0 ? `, ${groups.overdue.length} overdue` : ""}.
        </p>
      </div>

      <nav className="space-y-2" aria-label="Filter follow-ups">
        {allowedAll && (
          <div className="flex flex-wrap gap-2">
            <Link href={href({ scope: undefined })} className={chip(scope === "everyone")} aria-current={scope === "everyone" ? "page" : undefined}>Everyone</Link>
            <Link href={href({ scope: "mine" })} className={chip(scope === "mine")} aria-current={scope === "mine" ? "page" : undefined}>Mine</Link>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Link href={href({ kind: undefined })} className={chip(!kind)}>Any type</Link>
          {followUpKinds.map((k) => (
            <Link key={k} href={href({ kind: k })} className={chip(kind === k)}>{followUpKindLabels[k]}</Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={href({ source: undefined })} className={chip(!source)}>Any source</Link>
          {followUpSources.map((s) => (
            <Link key={s} href={href({ source: s })} className={chip(source === s)}>{followUpSourceLabels[s]}</Link>
          ))}
        </div>
      </nav>

      {canCreate && (
        <AddFollowUp defaultDate={defaultDate} dateHint="Defaults to 3 working days from today." assignees={assignees} defaultAssigneeId={user.id} buttonLabel="New follow-up" />
      )}

      {FOLLOW_UP_BUCKETS.map((b) => {
        const items = groups[b];
        if (items.length === 0 && (b === "done" || b === "later")) return null;
        return (
          <section key={b} aria-labelledby={`fu-${b}`} className="space-y-2">
            <h2 id={`fu-${b}`} className={cn("flex items-center gap-2 text-sm font-semibold uppercase tracking-wide", b === "overdue" && items.length > 0 ? "text-red-700 dark:text-red-400" : "text-muted-foreground")}>
              {followUpBucketLabels[b]} <span className="rounded-full bg-muted px-2 text-xs">{items.length}</span>
            </h2>
            {items.length === 0 ? (
              <Card><CardContent className="py-4 text-sm text-muted-foreground">Nothing here.</CardContent></Card>
            ) : (
              <ul className="space-y-2">
                {items.map((i) => (
                  <li key={i.id}>
                    <FollowUpRow
                      item={i}
                      today={today}
                      snoozeOptions={snoozeOptions}
                      assignees={assignees}
                      meId={user.id}
                      canEdit={canUpdate && (manageAll || i.assignedToId === user.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      {openCount === 0 && groups.done.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <ListTodo className="mx-auto mb-2 h-8 w-8 text-brand-plum" aria-hidden />
          <p className="font-medium">All clear</p>
          <p className="mt-1 text-sm text-muted-foreground">Add a follow-up here or from any customer, enquiry, quote or job.</p>
        </div>
      )}
    </div>
  );
}
