import { Trash2 } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RecordActionButton } from "@/components/record-action-button";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { addDays, toIsoDate } from "@/lib/crew-capacity";
import { absenceKindLabels } from "@/validators/crew";
import { listAbsences, listOperatives } from "@/services/crew.service";
import { AbsenceForm } from "./absence-form";
import { deleteAbsenceAction } from "./actions";

export const dynamic = "force-dynamic";

function fmt(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** Phase 3, section 1.4 -- holidays, training and other days off. */
export default async function DaysOffPage() {
  const user = await getCurrentUser();
  const manager = hasAnyRole(user, ["ADMIN", "OFFICE"]);
  if (!user || (!manager && !user.isOperative)) {
    return (
      <div className="space-y-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Days off</h1>
        <Badge variant="warning">Days off are for Admin, Office and operatives.</Badge>
      </div>
    );
  }

  const today = toIsoDate(new Date());
  const [operatives, absences] = await Promise.all([
    listOperatives(),
    listAbsences(addDays(today, -30), addDays(today, 366)),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Days off</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Holidays, training and other days someone can&apos;t work. They show on the calendar and on My day, warn when booking,
          and are taken out of available days.{manager ? "" : " You can add and remove your own holidays."}
        </p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-sm">Add days off</CardTitle></CardHeader>
        <CardContent>
          <AbsenceForm manager={manager} operatives={operatives.map((o) => ({ id: o.id, name: o.name }))} selfId={user.id} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm">Recent and upcoming</CardTitle></CardHeader>
        <CardContent>
          {absences.length === 0 ? (
            <p className="text-sm text-muted-foreground">No days off recorded.</p>
          ) : (
            <ul className="divide-y">
              {absences.map((a) => {
                const canRemove = manager || (a.userId === user.id && a.kind === "HOLIDAY");
                const past = a.endDate < today;
                return (
                  <li key={a.id} className={`flex flex-wrap items-center justify-between gap-3 py-3 ${past ? "opacity-60" : ""}`}>
                    <div className="min-w-0">
                      <p className="font-medium">
                        {a.userName} <Badge variant="secondary" className="ml-1">{absenceKindLabels[a.kind]}</Badge>
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {a.startDate === a.endDate ? fmt(a.startDate) : `${fmt(a.startDate)} – ${fmt(a.endDate)}`}
                        {a.note ? ` · ${a.note}` : ""}
                      </p>
                    </div>
                    {canRemove && (
                      <RecordActionButton
                        label="Remove"
                        variant="ghost"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        confirmMessage="Remove these days off?"
                        action={deleteAbsenceAction.bind(null, a.id)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
