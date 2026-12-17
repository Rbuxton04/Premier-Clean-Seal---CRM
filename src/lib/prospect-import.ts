import type { ProspectType } from "./outreach-rules";

// Phase 4B, section 3 -- CSV import of prospects. Pure: no DB, no Next, so
// the browser can parse and map the file, the server can re-run the same
// duplicate check before it writes anything, and
// scripts/check-prospect-import.mjs proves it.

export const IMPORT_MAX_ROWS = 2000;
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;

/**
 * RFC 4180-ish CSV: quoted fields, "" inside quotes, commas and line breaks
 * inside quotes, CRLF/LF/CR line endings, a UTF-8 byte-order mark (Excel adds
 * one). Also takes semicolon- or tab-separated files (Excel in some locales)
 * when the first line has more of those than commas.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r|\n/) === -1 ? src.length : src.search(/\r|\n/));
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delim = count(";") > count(",") && count(";") >= count("\t") ? ";" : count("\t") > count(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  // Drop wholly blank lines (a trailing newline, spacer rows).
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

export const importFields = [
  "name", "type", "town", "region", "postcode", "website", "rooms", "estimatedAnnualValue", "notes",
  "contactName", "contactFirstName", "contactLastName", "contactRole", "contactEmail", "contactPhone",
] as const;
export type ImportField = (typeof importFields)[number];

export const importFieldLabels: Record<ImportField, string> = {
  name: "Organisation name",
  type: "Type",
  town: "Town",
  region: "Region / county",
  postcode: "Postcode",
  website: "Website",
  rooms: "Rooms",
  estimatedAnnualValue: "Estimated annual value",
  notes: "Notes",
  contactName: "Contact name",
  contactFirstName: "Contact first name",
  contactLastName: "Contact last name",
  contactRole: "Contact role",
  contactEmail: "Contact email",
  contactPhone: "Contact phone",
};

/** Column index per field; null = not imported. */
export type ImportMapping = Record<ImportField, number | null>;

const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Exact (normalised) header names first; most specific fields first so
// "Contact name" goes to the contact, not the organisation.
const aliases: Array<[ImportField, string[]]> = [
  ["contactFirstName", ["first name", "firstname", "forename", "contact first name", "given name"]],
  ["contactLastName", ["last name", "lastname", "surname", "contact last name", "family name"]],
  ["contactName", ["contact", "contact name", "contact person", "full name", "person", "name of contact", "key contact", "decision maker"]],
  ["contactEmail", ["email", "e mail", "email address", "contact email", "work email", "e mail address"]],
  ["contactPhone", ["phone", "telephone", "tel", "phone number", "contact phone", "mobile", "telephone number", "direct dial", "work phone"]],
  ["contactRole", ["role", "job title", "title", "position", "contact role", "job role"]],
  ["name", ["name", "company", "company name", "organisation", "organization", "organisation name", "organization name", "business", "business name", "hotel", "hotel name", "prospect", "account", "account name", "property", "property name", "site"]],
  ["type", ["type", "category", "prospect type", "business type", "sector"]],
  ["town", ["town", "city", "locality", "town city", "post town"]],
  ["region", ["region", "county", "area", "state"]],
  ["postcode", ["postcode", "post code", "postal code", "zip", "zip code"]],
  ["website", ["website", "web", "url", "web site", "site url", "web address"]],
  ["rooms", ["rooms", "bedrooms", "keys", "room count", "no of rooms", "number of rooms", "bedroom count"]],
  ["estimatedAnnualValue", ["value", "estimated value", "annual value", "est value", "estimated annual value", "potential value"]],
  ["notes", ["notes", "note", "comments", "comment", "description"]],
];

/** Best guess at which column is which, from the header row. Each column is used at most once. */
export function guessMapping(headers: string[]): ImportMapping {
  const m = Object.fromEntries(importFields.map((f) => [f, null])) as ImportMapping;
  const used = new Set<number>();
  const keys = headers.map(headerKey);
  for (const [field, names] of aliases) {
    const i = keys.findIndex((k, idx) => !used.has(idx) && names.includes(k));
    if (i >= 0) { m[field] = i; used.add(i); }
  }
  // A lone "Name" column next to a separate company column is the contact.
  if (m.contactName == null && m.name != null && keys[m.name] === "name") {
    const company = keys.findIndex((k, idx) => !used.has(idx) && /company|organi[sz]ation|business|hotel/.test(k));
    if (company >= 0) { m.contactName = m.name; m.name = company; used.add(company); }
  }
  return m;
}

/** Text in a "Type" column -> a prospect type (or the fallback chosen for the file). */
export function parseProspectType(value: string, fallback: ProspectType): ProspectType {
  const v = value.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!v) return fallback;
  const exact = v.toUpperCase().replace(/ /g, "_");
  const codes: ProspectType[] = ["HOTEL", "HOTEL_GROUP", "FACILITIES_MANAGER", "MAIN_CONTRACTOR", "LETTING_AGENT", "HOUSING_PROVIDER", "OFFICE_OR_PUBLIC_BUILDING", "OTHER"];
  if ((codes as string[]).includes(exact)) return exact as ProspectType;
  const hotel = /\bhotels?\b|\binns?\b|guest ?house|\bb ?b\b|\bbnb\b|\blodges?\b|\bresorts?\b/.test(v);
  if (hotel && /\b(group|chain|collection|portfolio)\b/.test(v)) return "HOTEL_GROUP";
  if (hotel) return "HOTEL";
  if (/\bfacilit|\bfm\b/.test(v)) return "FACILITIES_MANAGER";
  if (/\bhousing\b|housing association|\bsocial landlord|registered provider/.test(v)) return "HOUSING_PROVIDER";
  if (/contractor|\bbuilders?\b|construction/.test(v)) return "MAIN_CONTRACTOR";
  if (/letting|estate agent|\bagents?\b|property manag|block manag/.test(v)) return "LETTING_AGENT";
  if (/\boffices?\b|\bpublic\b|council|\bschools?\b|college|universit|hospital|\bnhs\b/.test(v)) return "OFFICE_OR_PUBLIC_BUILDING";
  return fallback;
}

export type ImportContact = { name: string; role: string | null; email: string | null; phone: string | null };

export type ImportRow = {
  /** Line in the file (1 = the header row, so the first prospect is line 2). */
  line: number;
  name: string;
  type: ProspectType;
  town: string | null;
  region: string | null;
  postcode: string | null;
  website: string | null;
  rooms: number | null;
  estimatedAnnualValue: number | null;
  notes: string | null;
  contact: ImportContact | null;
  /** Problems that stop the row importing (shown in the preview). */
  errors: string[];
  /** Fields that were dropped but the row still imports (e.g. a bad email). */
  warnings: string[];
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** Mapped rows, validated. Wholly blank rows are already gone (parseCsv). */
export function buildImportRows(table: string[][], mapping: ImportMapping, fallbackType: ProspectType, hasHeader = true): ImportRow[] {
  const body = hasHeader ? table.slice(1) : table;
  return body.slice(0, IMPORT_MAX_ROWS).map((cells, i) => {
    const get = (f: ImportField): string => {
      const idx = mapping[f];
      return idx == null ? "" : (cells[idx] ?? "").replace(/\s+/g, " ").trim();
    };
    const opt = (f: ImportField, max: number) => { const v = get(f); return v ? clip(v, max) : null; };
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = clip(get("name"), 160);
    if (!name) errors.push("No organisation name");

    let rooms: number | null = null;
    const roomsRaw = get("rooms").replace(/[,\s]/g, "");
    if (roomsRaw) {
      const n = Number(roomsRaw);
      if (Number.isInteger(n) && n > 0 && n < 100000) rooms = n; else warnings.push(`Rooms "${get("rooms")}" isn't a whole number -- left blank`);
    }
    let value: number | null = null;
    const valueRaw = get("estimatedAnnualValue").replace(/[£$€,\s]/g, "").replace(/^gbp/i, "");
    if (valueRaw) {
      const n = Number(valueRaw);
      if (Number.isFinite(n) && n >= 0 && n < 1e10) value = Math.round(n * 100) / 100; else warnings.push(`Value "${get("estimatedAnnualValue")}" isn't a number -- left blank`);
    }
    let website = opt("website", 200);
    if (website && !/^https?:\/\//i.test(website)) website = /\.[a-z]{2,}/i.test(website) ? `https://${website}` : null;
    const postcode = opt("postcode", 12)?.toUpperCase() ?? null;

    let contactName = get("contactName") || [get("contactFirstName"), get("contactLastName")].filter(Boolean).join(" ");
    contactName = clip(contactName, 120);
    let email: string | null = get("contactEmail").toLowerCase() || null;
    if (email && !EMAIL_RE.test(email)) { warnings.push(`Email "${get("contactEmail")}" doesn't look right -- left blank`); email = null; }
    if (email) email = clip(email, 254);
    const phone = opt("contactPhone", 40);
    const role = opt("contactRole", 80);
    // A contact needs a name to be a contact; an email or phone with no name gets a placeholder name.
    const contact: ImportContact | null = contactName || email || phone ? { name: contactName || (role ?? "Main contact"), role, email, phone } : null;

    return {
      line: i + (hasHeader ? 2 : 1),
      name,
      type: parseProspectType(get("type"), fallbackType),
      town: opt("town", 80),
      region: opt("region", 80),
      postcode,
      website,
      rooms,
      estimatedAnnualValue: value,
      notes: opt("notes", 4000),
      contact,
      errors,
      warnings,
    };
  });
}

// ----- Duplicate check ------------------------------------------------------

/** Name for matching: case, punctuation, "&"/"and", "The ..." and company suffixes ignored. */
export function normaliseOrgName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|ltd|limited|plc|llp|llc|inc|co|uk)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const normalisePostcode = (p: string | null | undefined): string => (p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const normaliseEmail = (e: string | null | undefined): string => (e ?? "").trim().toLowerCase();

export type ExistingKind = "PROSPECT" | "HOTEL" | "CUSTOMER";
export type ExistingRecord = { kind: ExistingKind; id: string; name: string; postcode: string | null; emails: string[] };

export type DuplicateMatch =
  | { kind: ExistingKind; id: string; name: string; reason: "NAME_POSTCODE" | "EMAIL" }
  | { kind: "FILE"; line: number; name: string; reason: "NAME_POSTCODE" | "EMAIL" };

export const existingKindLabels: Record<ExistingKind | "FILE", string> = { PROSPECT: "Prospect", HOTEL: "Hotel", CUSTOMER: "Customer", FILE: "Earlier row" };
export const matchReasonLabels: Record<"NAME_POSTCODE" | "EMAIL", string> = { NAME_POSTCODE: "same name and postcode", EMAIL: "same contact email" };

const kindRank: Record<ExistingKind | "FILE", number> = { PROSPECT: 0, FILE: 1, HOTEL: 2, CUSTOMER: 3 };

function keysOf(name: string, postcode: string | null): string | null {
  const n = normaliseOrgName(name);
  const p = normalisePostcode(postcode);
  return n && p ? `${n}|${p}` : null;
}

/**
 * For each row, what it matches: existing prospects, hotel properties and
 * customers (by normalised name + postcode, or by the contact's email), and
 * earlier rows in the same file. Rows with errors match nothing. Sorted
 * most useful first: a prospect, then an earlier row, a hotel, a customer.
 */
export function findImportDuplicates(rows: ImportRow[], existing: ExistingRecord[]): DuplicateMatch[][] {
  const byKey = new Map<string, ExistingRecord[]>();
  const byEmail = new Map<string, ExistingRecord[]>();
  const push = <T>(m: Map<string, T[]>, k: string, v: T) => m.set(k, [...(m.get(k) ?? []), v]);
  for (const e of existing) {
    const k = keysOf(e.name, e.postcode);
    if (k) push(byKey, k, e);
    for (const em of e.emails) if (normaliseEmail(em)) push(byEmail, normaliseEmail(em), e);
  }
  const fileKey = new Map<string, ImportRow>();
  const fileEmail = new Map<string, ImportRow>();
  return rows.map((r) => {
    if (r.errors.length) return [];
    const out: DuplicateMatch[] = [];
    const seen = new Set<string>();
    const add = (m: DuplicateMatch) => {
      const id = m.kind === "FILE" ? `FILE:${m.line}` : `${m.kind}:${m.id}`;
      if (!seen.has(id)) { seen.add(id); out.push(m); }
    };
    const k = keysOf(r.name, r.postcode);
    const em = normaliseEmail(r.contact?.email);
    if (k) for (const e of byKey.get(k) ?? []) add({ kind: e.kind, id: e.id, name: e.name, reason: "NAME_POSTCODE" });
    if (em) for (const e of byEmail.get(em) ?? []) add({ kind: e.kind, id: e.id, name: e.name, reason: "EMAIL" });
    if (k && fileKey.has(k)) { const f = fileKey.get(k)!; add({ kind: "FILE", line: f.line, name: f.name, reason: "NAME_POSTCODE" }); }
    if (em && fileEmail.has(em)) { const f = fileEmail.get(em)!; add({ kind: "FILE", line: f.line, name: f.name, reason: "EMAIL" }); }
    if (k && !fileKey.has(k)) fileKey.set(k, r);
    if (em && !fileEmail.has(em)) fileEmail.set(em, r);
    return out.sort((a, b) => kindRank[a.kind] - kindRank[b.kind]);
  });
}

export type ImportDecision = "add" | "merge" | "skip";

/** The starting choice for a row: rows with errors are skipped, a match is merged, anything else added. */
export function defaultDecision(row: ImportRow, matches: DuplicateMatch[]): ImportDecision {
  if (row.errors.length) return "skip";
  return matches.length ? "merge" : "add";
}

/**
 * What "merge" fills on an existing prospect: only fields that are blank
 * there (never overwrites what someone typed), plus notes appended.
 */
export function mergeFill<T extends { town: string | null; region: string | null; postcode: string | null; website: string | null; rooms: number | null; estimatedAnnualValue: number | null; notes: string | null }>(
  current: T,
  row: ImportRow,
): Partial<Pick<T, "town" | "region" | "postcode" | "website" | "rooms" | "estimatedAnnualValue" | "notes">> {
  const out: Record<string, unknown> = {};
  for (const f of ["town", "region", "postcode", "website", "rooms", "estimatedAnnualValue"] as const) {
    if ((current[f] == null || current[f] === "") && row[f] != null) out[f] = row[f];
  }
  if (row.notes && !(current.notes ?? "").includes(row.notes)) out.notes = current.notes ? `${current.notes}\n\n${row.notes}` : row.notes;
  return out as Partial<Pick<T, "town" | "region" | "postcode" | "website" | "rooms" | "estimatedAnnualValue" | "notes">>;
}

/** Whether merging should add the row's contact to the prospect (not if one with that email -- or that exact name -- is already there). */
export function shouldAddContact(row: ImportRow, existingContacts: Array<{ name: string; email: string | null }>): boolean {
  const c = row.contact;
  if (!c) return false;
  const em = normaliseEmail(c.email);
  if (em && existingContacts.some((x) => normaliseEmail(x.email) === em)) return false;
  const nm = c.name.trim().toLowerCase();
  return !existingContacts.some((x) => x.name.trim().toLowerCase() === nm && (!em || !x.email));
}
