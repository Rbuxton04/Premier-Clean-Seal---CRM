/**
 * Resend email seam. Until RESEND_API_KEY is set, isResendConfigured() is
 * false and callers should fall back to showing the approval link in-app
 * for staff to send manually — nothing here is called yet. Uses raw fetch
 * against Resend's REST API rather than their SDK, since this is the only
 * call site and it keeps the dependency footprint down.
 */
export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export type SendQuoteEmailInput = {
  to: string;
  customerName: string;
  quoteNumber: string;
  approvalUrl: string;
  pdfBuffer?: Buffer;
};

// EMAIL_FROM must be a verified sender on the connected Resend domain (see
// .env.example) -- falls back to the original hardcoded address so nothing
// breaks if it's left unset. EMAIL_REPLY_TO is optional: set it to route
// customer replies to a normal inbox instead of the send-only from-address.
const FROM_ADDRESS = process.env.EMAIL_FROM || "Premier Clean & Seal <quotes@premiercleanandseal.co.uk>";
const REPLY_TO = process.env.EMAIL_REPLY_TO || undefined;

export async function sendQuoteEmail(input: SendQuoteEmailInput): Promise<void> {
  if (!isResendConfigured()) {
    throw new Error("RESEND_API_KEY is not set.");
  }

  // The visible text is a short label, not the raw URL -- the exact URL only
  // ever lives in the href, so it can't be corrupted by an email client
  // inserting a soft hyphen where long wrappable text wraps onto a new line.
  const html = `
    <p>Hi ${input.customerName},</p>
    <p>Please find your quote <strong>${input.quoteNumber}</strong> from Premier Clean &amp; Seal attached.</p>
    <div style="text-align:center; margin:20px 0;">
      <a href="${input.approvalUrl}" style="background:#3C2263; color:#ffffff; text-decoration:none; padding:12px 24px; border-radius:6px; font-size:14px; font-weight:600; display:inline-block;">
        Approve Quote Online
      </a>
    </div>
    <p>This link lets you review the full breakdown, approve or decline, and see our warranty terms.</p>
    <p>Thanks,<br/>Premier Clean &amp; Seal</p>
  `;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_ADDRESS,
      to: [input.to],
      reply_to: REPLY_TO,
      subject: `Your quote ${input.quoteNumber} from Premier Clean & Seal`,
      html,
      attachments: input.pdfBuffer
        ? [{ filename: `${input.quoteNumber}.pdf`, content: input.pdfBuffer.toString("base64") }]
        : undefined,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend API error (${res.status}): ${body}`);
  }
}

export type SendInvoiceEmailInput = {
  to: string;
  customerName: string;
  invoiceNumber: string;
  amountDueFormatted: string;
  dueDateFormatted: string;
  poNumber?: string | null;
  viewUrl: string;
  /** Rendered bank details / payment instructions block, already HTML-escaped by the caller -- empty string if the owner hasn't filled these in yet (Phase 2A, section 5). */
  paymentDetailsHtml: string;
  /** Phase 2A, section 4 -- rendered CIS block, already HTML-escaped by the caller; empty string when cisApplies is false. */
  cisHtml?: string;
  pdfBuffer?: Buffer;
};

/** Phase 2A, section 1 -- modelled closely on sendQuoteEmail above, just for an already-issued invoice rather than a quote awaiting approval. */
export async function sendInvoiceEmail(input: SendInvoiceEmailInput): Promise<void> {
  if (!isResendConfigured()) {
    throw new Error("RESEND_API_KEY is not set.");
  }

  const html = `
    <p>Hi ${input.customerName},</p>
    <p>Please find your invoice <strong>${input.invoiceNumber}</strong> from Premier Clean &amp; Seal attached.</p>
    <p>Amount due: <strong>${input.amountDueFormatted}</strong><br/>
    Due date: <strong>${input.dueDateFormatted}</strong>${input.poNumber ? `<br/>Your reference: <strong>${input.poNumber}</strong>` : ""}</p>
    <div style="text-align:center; margin:20px 0;">
      <a href="${input.viewUrl}" style="background:#3C2263; color:#ffffff; text-decoration:none; padding:12px 24px; border-radius:6px; font-size:14px; font-weight:600; display:inline-block;">
        View &amp; Download Invoice
      </a>
    </div>
    ${input.cisHtml ?? ""}
    ${input.paymentDetailsHtml}
    <p>Thanks,<br/>Premier Clean &amp; Seal</p>
  `;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_ADDRESS,
      to: [input.to],
      reply_to: REPLY_TO,
      subject: `Invoice ${input.invoiceNumber} from Premier Clean & Seal`,
      html,
      attachments: input.pdfBuffer
        ? [{ filename: `${input.invoiceNumber}.pdf`, content: input.pdfBuffer.toString("base64") }]
        : undefined,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend API error (${res.status}): ${body}`);
  }
}

export type SendPortalLinkEmailInput = {
  to: string;
  customerName: string;
  url: string;
};

export async function sendPortalLinkEmail(input: SendPortalLinkEmailInput): Promise<void> {
  if (!isResendConfigured()) {
    throw new Error("RESEND_API_KEY is not set.");
  }

  const html = `
    <p>Hi ${input.customerName},</p>
    <p>You can view your quotes, invoices, warranty certificates and job photos with Premier Clean &amp; Seal any time using your own customer portal:</p>
    <div style="text-align:center; margin:20px 0;">
      <a href="${input.url}" style="background:#3C2263; color:#ffffff; text-decoration:none; padding:12px 24px; border-radius:6px; font-size:14px; font-weight:600; display:inline-block;">
        Open Your Customer Portal
      </a>
    </div>
    <p>No password needed — this link is just for you. If you didn't expect this email, please ignore it.</p>
    <p>Thanks,<br/>Premier Clean &amp; Seal</p>
  `;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_ADDRESS,
      to: [input.to],
      reply_to: REPLY_TO,
      subject: "Your Premier Clean & Seal customer portal",
      html,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend API error (${res.status}): ${body}`);
  }
}
