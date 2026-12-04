import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { getJob } from "@/services/job.service";
import { listProductOptions } from "@/services/property.service";
import { CompletionWizard } from "./completion-wizard";
import { PoPrompt } from "./po-prompt";
import { getLabourPrefill } from "@/services/labour.service";
import { isUserAssignedToJob } from "@/services/booking.service";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole, hasRole } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function JobCompletePage({ params }: { params: { id: string } }) {
  const job = await getJob(params.id);
  if (!job) notFound();
  if (job.status === "COMPLETED") redirect(`/jobs/${job.id}`);
  const user = await getCurrentUser();
  // Phase 3: a pure TECHNICIAN only completes jobs they are booked on (or lead).
  if (hasRole(user, "TECHNICIAN") && !hasAnyRole(user, ["ADMIN", "OFFICE"]) && !(await isUserAssignedToJob(job.id, user!.id))) notFound();

  const [products, labourPrefill] = await Promise.all([listProductOptions().catch(() => []), getLabourPrefill(job.id)]);

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-16">
      <div>
        <Link href={`/jobs/${job.id}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to job
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Complete {job.jobNumber}</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 text-sm text-muted-foreground">{job.customer.name}{job.property ? ` — ${job.property.addressLine1}, ${job.property.postcode}` : ""}</p>
      </div>

      {job.customer.poRequired && !job.poNumber && <PoPrompt jobId={job.id} />}

      <CompletionWizard
        jobId={job.id}
        scheduledStart={job.scheduledStart}
        products={products}
        labourPrefill={labourPrefill}
      />
    </div>
  );
}
