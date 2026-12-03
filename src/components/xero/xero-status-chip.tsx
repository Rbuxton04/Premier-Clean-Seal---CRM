import { Badge } from "@/components/ui/badge";

// Phase 2B, section 4 -- the Xero status chip on the invoices list and
// detail page. Only ever rendered when Xero is connected.

const labels: Record<string, { text: string; variant: "success" | "warning" | "danger" | "outline" | "secondary" }> = {
  DRAFT: { text: "Xero: draft", variant: "secondary" },
  SUBMITTED: { text: "Xero: awaiting approval", variant: "secondary" },
  AUTHORISED: { text: "Xero: approved", variant: "success" },
  PAID: { text: "Xero: paid", variant: "success" },
  VOIDED: { text: "Xero: voided", variant: "danger" },
  DELETED: { text: "Xero: deleted", variant: "outline" },
};

export function XeroStatusChip({ xeroInvoiceId, xeroStatus, xeroSyncError, xeroPaymentFlag = null }: { xeroInvoiceId: string | null; xeroStatus: string | null; xeroSyncError: string | null; xeroPaymentFlag?: string | null }) {
  if (!xeroInvoiceId) {
    return xeroSyncError
      ? <Badge variant="warning" title={xeroSyncError}>Xero: needs attention</Badge>
      : <Badge variant="outline" className="text-muted-foreground">Not in Xero</Badge>;
  }
  const l = labels[xeroStatus ?? ""] ?? { text: `Xero: ${(xeroStatus ?? "linked").toLowerCase()}`, variant: "outline" as const };
  const attention = [xeroSyncError, xeroPaymentFlag].filter(Boolean).join(" ");
  return (
    <Badge variant={attention ? "warning" : l.variant} title={attention || undefined}>
      {l.text}{attention ? " (!)" : ""}
      {attention && <span className="sr-only"> -- needs attention: {attention}</span>}
    </Badge>
  );
}
