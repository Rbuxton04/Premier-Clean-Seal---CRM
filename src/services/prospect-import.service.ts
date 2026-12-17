import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import {
  findImportDuplicates, mergeFill, shouldAddContact, type DuplicateMatch, type ExistingRecord, type ImportDecision, type ImportRow,
} from "@/lib/prospect-import";

// Phase 4B, section 3 -- CSV import of prospects. The browser parses and maps
// the file (src/lib/prospect-import.ts); the server looks up what already
// exists, runs the same duplicate check, and -- on import -- re-runs it
// itself rather than trusting ids from the browser.

export type ImportPreviewRow = { matches: DuplicateMatch[] };

export type ImportResult = {
  added: number;
  merged: number;
  skipped: number;
  /** Rows that were added linked to an existing hotel or customer. */
  linked: number;
  lines: Array<{ line: number; outcome: "added" | "merged" | "linked" | "skipped"; prospectId: string | null; name: string }>;
};

/** Everything a row could be a duplicate of: prospects (and their contacts' emails), hotel properties, customers (by company/name at each property postcode). */
export async function loadImportExisting(): Promise<ExistingRecord[]> {
  const [prospects, hotels, customers] = await Promise.all([
    db.prospect.findMany({
      where: { organisationId: ORG_ID, deletedAt: null },
      select: { id: true, name: true, postcode: true, contacts: { where: { deletedAt: null }, select: { email: true } } },
    }),
    db.hotelProperty.findMany({ where: { organisationId: ORG_ID }, select: { id: true, name: true, postcode: true, siteContactEmail: true } }),
    db.customer.findMany({
      where: { organisationId: ORG_ID, deletedAt: null },
      select: { id: true, name: true, company: true, email: true, properties: { where: { deletedAt: null }, select: { postcode: true } } },
    }),
  ]);
  const out: ExistingRecord[] = [];
  for (const p of prospects) out.push({ kind: "PROSPECT", id: p.id, name: p.name, postcode: p.postcode, emails: p.contacts.map((c) => c.email).filter((e): e is string => !!e) });
  for (const h of hotels) out.push({ kind: "HOTEL", id: h.id, name: h.name, postcode: h.postcode, emails: h.siteContactEmail ? [h.siteContactEmail] : [] });
  for (const c of customers) {
    const postcodes = c.properties.length ? Array.from(new Set(c.properties.map((p) => p.postcode))) : [null];
    const names = Array.from(new Set([c.company, c.name].filter((n): n is string => !!n?.trim())));
    let first = true;
    for (const name of names) for (const postcode of postcodes) {
      // The email is only needed once per customer.
      out.push({ kind: "CUSTOMER", id: c.id, name, postcode, emails: first && c.email ? [c.email] : [] });
      first = false;
    }
  }
  return out;
}

/** Preview: what each row matches. Same order as the rows. */
export async function previewProspectImport(rows: ImportRow[]): Promise<ImportPreviewRow[]> {
  const existing = await loadImportExisting();
  return findImportDuplicates(rows, existing).map((matches) => ({ matches }));
}

/**
 * Writes the import in one transaction. Each row's matches are worked out
 * again here, against the database plus the prospects this import has
 * already made, so "merge" on a row that repeats an earlier row lands on
 * the prospect that row just created.
 *   add   -> new prospect in TO_CONTACT, source "CSV import"
 *   merge -> into the matched prospect (blank fields filled, notes appended,
 *            contact added if new); a hotel match with no prospect yet makes
 *            a prospect linked to that hotel; a customer match makes one
 *            linked to the customer. No match left -> added.
 *   skip  -> nothing
 */
export async function importProspects(rows: ImportRow[], decisions: ImportDecision[], actorId: string | null): Promise<ImportResult> {
  const existing = await loadImportExisting();
  return db.$transaction(
    async (tx) => {
      // Same lock as hotel prospect creation, so an import can't race "Create prospect" on a hotel.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pcs-prospect-hotel'))`;
      const result: ImportResult = { added: 0, merged: 0, skipped: 0, linked: 0, lines: [] };
      const made: ExistingRecord[] = [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const decision = row.errors.length ? "skip" : decisions[i] ?? "skip";
        if (decision === "skip") {
          result.skipped++;
          result.lines.push({ line: row.line, outcome: "skipped", prospectId: null, name: row.name });
          continue;
        }
        const matches = decision === "merge" ? findImportDuplicates([row], [...existing, ...made])[0] : [];
        // A FILE match can't happen when checking one row on its own; rows this import made are in `made` as prospects.
        const target = matches.find((m) => m.kind === "PROSPECT") ?? matches.find((m) => m.kind === "HOTEL") ?? matches.find((m) => m.kind === "CUSTOMER") ?? null;

        if (target && target.kind === "PROSPECT") {
          const cur = await tx.prospect.findUniqueOrThrow({
            where: { id: target.id },
            select: { town: true, region: true, postcode: true, website: true, rooms: true, estimatedAnnualValue: true, notes: true, contacts: { where: { deletedAt: null }, select: { name: true, email: true } } },
          });
          const fill = mergeFill({ ...cur, estimatedAnnualValue: cur.estimatedAnnualValue != null ? Number(cur.estimatedAnnualValue) : null }, row);
          if (Object.keys(fill).length) await tx.prospect.update({ where: { id: target.id }, data: fill });
          if (row.contact && shouldAddContact(row, cur.contacts)) {
            await tx.prospectContact.create({ data: { prospectId: target.id, ...row.contact, isPrimary: cur.contacts.length === 0 } });
            const rec = made.find((m) => m.id === target.id) ?? existing.find((m) => m.kind === "PROSPECT" && m.id === target.id);
            if (rec && row.contact.email) rec.emails.push(row.contact.email);
          }
          result.merged++;
          result.lines.push({ line: row.line, outcome: "merged", prospectId: target.id, name: row.name });
          continue;
        }

        let hotelPropertyId: string | null = null;
        let hotelGroupId: string | null = null;
        let customerId: string | null = null;
        let rooms = row.rooms;
        if (target?.kind === "HOTEL") {
          const h = await tx.hotelProperty.findUnique({ where: { id: target.id }, select: { id: true, hotelGroupId: true, customerId: true, totalBedrooms: true, prospects: { where: { deletedAt: null }, select: { id: true }, take: 1 } } });
          if (h?.prospects[0]) {
            // The hotel already has a prospect (made since the preview, say) -- merge into that instead.
            const pid = h.prospects[0].id;
            const cur = await tx.prospect.findUniqueOrThrow({ where: { id: pid }, select: { town: true, region: true, postcode: true, website: true, rooms: true, estimatedAnnualValue: true, notes: true, contacts: { where: { deletedAt: null }, select: { name: true, email: true } } } });
            const fill = mergeFill({ ...cur, estimatedAnnualValue: cur.estimatedAnnualValue != null ? Number(cur.estimatedAnnualValue) : null }, row);
            if (Object.keys(fill).length) await tx.prospect.update({ where: { id: pid }, data: fill });
            if (row.contact && shouldAddContact(row, cur.contacts)) await tx.prospectContact.create({ data: { prospectId: pid, ...row.contact, isPrimary: cur.contacts.length === 0 } });
            result.merged++;
            result.lines.push({ line: row.line, outcome: "merged", prospectId: pid, name: row.name });
            continue;
          }
          if (h) {
            hotelPropertyId = h.id;
            hotelGroupId = h.hotelGroupId;
            customerId = h.customerId;
            rooms = rooms ?? h.totalBedrooms;
          }
        } else if (target?.kind === "CUSTOMER") {
          customerId = target.id;
        }

        const p = await tx.prospect.create({
          data: {
            organisationId: ORG_ID,
            name: row.name,
            type: hotelPropertyId ? "HOTEL" : row.type,
            stage: "TO_CONTACT",
            town: row.town,
            region: row.region,
            postcode: row.postcode,
            website: row.website,
            rooms,
            estimatedAnnualValue: row.estimatedAnnualValue,
            notes: row.notes,
            source: "CSV import",
            ownerId: actorId,
            hotelPropertyId,
            hotelGroupId,
            customerId,
          },
          select: { id: true },
        });
        if (row.contact) await tx.prospectContact.create({ data: { prospectId: p.id, ...row.contact, isPrimary: true } });
        made.push({ kind: "PROSPECT", id: p.id, name: row.name, postcode: row.postcode, emails: row.contact?.email ? [row.contact.email] : [] });
        const linked = hotelPropertyId != null || customerId != null;
        if (linked) result.linked++;
        else result.added++;
        result.lines.push({ line: row.line, outcome: linked ? "linked" : "added", prospectId: p.id, name: row.name });
      }
      return result;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
