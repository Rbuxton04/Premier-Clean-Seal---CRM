"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleReverseChargeAction } from "./actions";

/** Phase 2A, section 4.8 -- only rendered when the org is VAT registered (checked by the caller). This app never decides whether reverse charge applies; it just carries the flag the owner/accountant sets. */
export function ReverseChargeToggle({ invoiceId, reverseCharge }: { invoiceId: string; reverseCharge: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <input
        type="checkbox"
        defaultChecked={reverseCharge}
        disabled={pending}
        onChange={(e) => startTransition(async () => {
          await toggleReverseChargeAction(invoiceId, e.target.checked);
          router.refresh();
        })}
        className="h-4 w-4 rounded border-input accent-[#3C2263]"
      />
      VAT domestic reverse charge applies to this invoice
    </label>
  );
}
