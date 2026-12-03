// Phase 2B, section 3 -- deciding which Xero contact a customer is, from
// Xero contact search results. Pure (no DB, no fetch) so
// scripts/check-xero-contact-match.mjs proves the rules:
//
//   1. search by email first: exactly one active contact with that exact
//      email -> link it automatically;
//   2. else by name or company: exactly one active contact whose name is
//      an exact (case/space-insensitive) match, and whose email doesn't
//      contradict the customer's -> link it automatically;
//   3. several, or only fuzzy hits -> the user picks one or "Create new";
//   4. nothing at all -> safe to create a new contact (no duplicate risk).
//
// Never auto-picks between two plausible contacts -- the whole point is
// no silent duplicates and no silent wrong links.

export type XeroContactCandidate = {
  contactId: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  status: string;
};

export type CustomerForMatch = { name: string; company: string | null; email: string | null };

export type ContactMatch =
  | { kind: "exact"; contact: XeroContactCandidate; matchedOn: "email" | "name" }
  | { kind: "choose"; candidates: XeroContactCandidate[]; reason: string }
  | { kind: "none" };

export function normaliseName(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[.,'’"]/g, "")
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ")
    .trim();
}

function normaliseEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function uniqueById(list: XeroContactCandidate[]): XeroContactCandidate[] {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.contactId) ? false : (seen.add(c.contactId), true)));
}

function isNameMatch(customer: CustomerForMatch, c: XeroContactCandidate): boolean {
  const targets = [normaliseName(customer.company), normaliseName(customer.name)].filter(Boolean);
  const person = normaliseName(`${c.firstName ?? ""} ${c.lastName ?? ""}`);
  return targets.includes(normaliseName(c.name)) || (person !== "" && person === normaliseName(customer.name) && !customer.company);
}

export function matchXeroContact(
  customer: CustomerForMatch,
  emailResults: XeroContactCandidate[],
  nameResults: XeroContactCandidate[]
): ContactMatch {
  const active = (list: XeroContactCandidate[]) => list.filter((c) => c.status !== "ARCHIVED");
  const byEmail = uniqueById(active(emailResults));
  const byName = uniqueById(active(nameResults));
  const customerEmail = normaliseEmail(customer.email);

  if (customerEmail) {
    const emailMatches = byEmail.filter((c) => normaliseEmail(c.email) === customerEmail);
    if (emailMatches.length === 1) return { kind: "exact", contact: emailMatches[0], matchedOn: "email" };
    if (emailMatches.length > 1) {
      return { kind: "choose", candidates: emailMatches, reason: `${emailMatches.length} Xero contacts share the email ${customer.email}.` };
    }
  }

  const nameMatches = byName.filter((c) => isNameMatch(customer, c));
  // A same-named contact with a DIFFERENT email is probably someone else.
  const compatible = nameMatches.filter((c) => !customerEmail || !c.email || normaliseEmail(c.email) === customerEmail);
  if (nameMatches.length === 1 && compatible.length === 1) {
    return { kind: "exact", contact: compatible[0], matchedOn: "name" };
  }
  if (nameMatches.length > 0) {
    return {
      kind: "choose",
      candidates: nameMatches,
      reason: nameMatches.length > 1 ? `${nameMatches.length} Xero contacts have this name.` : "A Xero contact has this name but a different email.",
    };
  }

  const fuzzy = uniqueById([...byEmail, ...byName]);
  if (fuzzy.length > 0) {
    return { kind: "choose", candidates: fuzzy, reason: "Xero has similar contacts but no exact match." };
  }
  return { kind: "none" };
}

export type AddressForContact = { addressLine1: string; addressLine2: string | null; city: string | null; postcode: string };
export type CustomerForContact = { name: string; company: string | null; email: string | null; phone: string | null };

/**
 * Body for PUT /Contacts. Name is the company when there is one (that's
 * who the invoice is addressed to), otherwise the person; the person goes
 * in FirstName/LastName either way. The billing address is Xero's POBOX
 * address type (its "postal/billing" slot -- STREET is the physical one).
 */
export function buildNewXeroContact(customer: CustomerForContact, billing: AddressForContact | null): Record<string, unknown> {
  const person = customer.name.trim().replace(/\s+/g, " ");
  const space = person.indexOf(" ");
  const firstName = space > 0 ? person.slice(0, space) : person;
  const lastName = space > 0 ? person.slice(space + 1) : "";

  const contact: Record<string, unknown> = {
    Name: (customer.company?.trim() || person).slice(0, 255),
    FirstName: firstName.slice(0, 255),
  };
  if (lastName) contact.LastName = lastName.slice(0, 255);
  if (customer.email?.trim()) contact.EmailAddress = customer.email.trim();
  if (customer.phone?.trim()) contact.Phones = [{ PhoneType: "DEFAULT", PhoneNumber: customer.phone.trim() }];
  if (billing) {
    contact.Addresses = [{
      AddressType: "POBOX",
      AddressLine1: billing.addressLine1,
      ...(billing.addressLine2 ? { AddressLine2: billing.addressLine2 } : {}),
      ...(billing.city ? { City: billing.city } : {}),
      PostalCode: billing.postcode,
      Country: "United Kingdom",
    }];
  }
  return contact;
}

/** Maps a raw Xero Contact object to the fields matching needs. */
export function toCandidate(raw: Record<string, unknown>): XeroContactCandidate | null {
  const id = typeof raw.ContactID === "string" ? raw.ContactID : null;
  if (!id) return null;
  const s = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
  return {
    contactId: id,
    name: s(raw.Name) ?? "",
    firstName: s(raw.FirstName),
    lastName: s(raw.LastName),
    email: s(raw.EmailAddress),
    status: s(raw.ContactStatus) ?? "ACTIVE",
  };
}
