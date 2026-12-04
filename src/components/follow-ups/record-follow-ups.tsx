import { ListTodo } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth";
import { can, hasAnyRole, seesAllFollowUps } from "@/lib/permissions";
import {
  getSnoozeOptions, listAssignees, listOpenForRecord, ukToday, workingDaysFromToday, type FollowUpRecordRef,
} from "@/services/follow-up.service";
import { FollowUpRow } from "./follow-up-row";
import { AddFollowUp } from "./add-follow-up";

// Phase 4A, section 1 -- the "Follow-ups" card on customer, enquiry, quote,
// job and partner pages: the record's open follow-ups plus "Add follow-up".
// Server Component -- only ever rendered from server pages.

export async function RecordFollowUps({
  refs,
  defaultTitle,
  title = "Follow-ups",
}: {
  /** Which follow-ups to list (any of the record's links). */
  refs: FollowUpRecordRef;
  defaultTitle?: string;
  title?: string;
}) {
  const user = await getCurrentUser();
  const [allItems, assignees, snoozeOptions, defaultDate] = await Promise.all([
    listOpenForRecord(refs).catch(() => []),
    listAssignees(),
    getSnoozeOptions(),
    workingDaysFromToday(3),
  ]);
  const today = ukToday();
  // Technician-only users see just their own, as on /follow-ups.
  const items = seesAllFollowUps(user) ? allItems : allItems.filter((i) => i.assignedToId === user?.id);
  const canCreate = user ? await can(user.roles, "followUps", "create") : false;
  const canUpdate = user ? await can(user.roles, "followUps", "update") : false;
  const manageAll = hasAnyRole(user, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES"]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <ListTodo className="h-4 w-4 text-brand-plum" aria-hidden /> {title}
          {items.length > 0 && <span className="rounded-full bg-brand-plum/10 px-2 text-xs font-semibold text-brand-plum">{items.length} open</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open follow-ups.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((i) => (
              <li key={i.id}>
                <FollowUpRow
                  item={i}
                  today={today}
                  snoozeOptions={snoozeOptions}
                  assignees={assignees}
                  meId={user?.id ?? null}
                  canEdit={canUpdate && (manageAll || i.assignedToId === user?.id)}
                  showLink={false}
                />
              </li>
            ))}
          </ul>
        )}
        {canCreate && (
          <AddFollowUp
            links={refs}
            defaultTitle={defaultTitle}
            defaultDate={defaultDate}
            dateHint="Defaults to 3 working days from today."
            assignees={assignees}
            defaultAssigneeId={user?.id ?? null}
          />
        )}
      </CardContent>
    </Card>
  );
}
