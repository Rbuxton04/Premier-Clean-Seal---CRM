import Link from "next/link";
import { ListTodo } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FollowUpRow } from "@/components/follow-ups/follow-up-row";
import type { FollowUpItem, SnoozeOption } from "@/services/follow-up.service";

// Phase 4A, section 1 -- "Today's follow-ups": overdue + due today across
// everyone, the viewer's own first.

export function FollowUpsCard({
  data,
  snoozeOptions,
  assignees,
  meId,
  canEditAll,
}: {
  data: { items: FollowUpItem[]; total: number; mine: number; today: string };
  snoozeOptions: SnoozeOption[];
  assignees: Array<{ id: string; name: string }>;
  meId: string | null;
  canEditAll: boolean;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-sm">
          <ListTodo className="h-4 w-4 text-brand-plum" aria-hidden /> Today&apos;s follow-ups
          <span className="rounded-full bg-brand-plum/10 px-2 text-xs font-semibold text-brand-plum">{data.total}</span>
          {data.mine > 0 && <span className="text-xs font-normal text-muted-foreground">({data.mine} yours)</span>}
        </CardTitle>
        <Link href="/follow-ups" className="text-xs font-medium text-primary hover:underline">All follow-ups →</Link>
      </CardHeader>
      <CardContent>
        {data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing overdue or due today.</p>
        ) : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {data.items.map((i) => (
              <li key={i.id}>
                <FollowUpRow item={i} today={data.today} snoozeOptions={snoozeOptions} assignees={assignees} meId={meId} canEdit={canEditAll || i.assignedToId === meId} compact />
              </li>
            ))}
          </ul>
        )}
        {data.total > data.items.length && (
          <p className="mt-2 text-xs text-muted-foreground">
            And {data.total - data.items.length} more -- <Link href="/follow-ups" className="text-primary hover:underline">see them all</Link>.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
