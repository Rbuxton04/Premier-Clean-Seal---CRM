import { NextResponse } from "next/server";
import { getInvoiceByToken, getInvoicePdfBuffer } from "@/services/invoice.service";

// Public -- authorised by the unguessable view token only, no login. Same
// pattern as /api/public/quotes/[token]/pdf.
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const invoice = await getInvoiceByToken(params.token);
  if (!invoice) return NextResponse.json({ message: "Not found" }, { status: 404 });

  const buffer = await getInvoicePdfBuffer(invoice);
  return new NextResponse(buffer as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${invoice.invoiceNumber}.pdf"`,
    },
  });
}
