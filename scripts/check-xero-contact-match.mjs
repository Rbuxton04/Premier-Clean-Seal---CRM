// Standalone proof of src/lib/xero/contact-match.ts (Phase 2B, section 3)
// -- contact matching: links on a single exact match, asks on several or
// fuzzy, creates only when Xero has nothing similar; and the new-contact
// body. Fixtures follow Xero's GET /Contacts shape.
// Run with: node --experimental-strip-types scripts/check-xero-contact-match.mjs
import { matchXeroContact, buildNewXeroContact, toCandidate, normaliseName } from "../src/lib/xero/contact-match.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const c = (id, name, email = null, extra = {}) =>
  toCandidate({ ContactID: id, Name: name, EmailAddress: email, ContactStatus: "ACTIVE", ...extra });

const jane = { name: "Jane Smith", company: null, email: "jane@example.com" };
const acme = { name: "Bob Jones", company: "Acme Builders Ltd", email: "accounts@acme.example" };

// --- email ---------------------------------------------------------------
{
  const m = matchXeroContact(jane, [c("1", "Jane Smith", "JANE@example.com")], []);
  check("email: one exact (case-insensitive) -> auto-link", m.kind === "exact" && m.contact.contactId === "1" && m.matchedOn === "email", JSON.stringify(m));
}
{
  const m = matchXeroContact(jane, [c("1", "Jane Smith", "jane@example.com"), c("2", "J Smith Lettings", "jane@example.com")], []);
  check("email: two contacts share the email -> ask", m.kind === "choose" && m.candidates.length === 2, JSON.stringify(m));
}
{
  // searchTerm also matches names -- a result with a different email isn't an email match.
  const m = matchXeroContact(jane, [c("3", "Jane Smithson", "js@other.example")], []);
  check("email: search hit with a different email is only fuzzy -> ask", m.kind === "choose", JSON.stringify(m));
}
{
  const m = matchXeroContact(jane, [c("1", "Jane Smith", "jane@example.com", { ContactStatus: "ARCHIVED" })], []);
  check("email: archived contact ignored -> nothing -> create", m.kind === "none", JSON.stringify(m));
}

// --- name / company ------------------------------------------------------------
{
  const m = matchXeroContact(acme, [], [c("10", "ACME  Builders Ltd.", null)]);
  check("company: exact after normalising case/spaces/punctuation -> auto-link", m.kind === "exact" && m.contact.contactId === "10" && m.matchedOn === "name", JSON.stringify(m));
}
{
  const m = matchXeroContact(acme, [], [c("10", "Acme Builders Ltd", "someone@else.example")]);
  check("company: same name but a different email -> ask, don't auto-link", m.kind === "choose" && m.candidates.length === 1, JSON.stringify(m));
}
{
  const m = matchXeroContact(acme, [], [c("10", "Acme Builders Ltd", "accounts@acme.example")]);
  check("company: same name, same email -> auto-link", m.kind === "exact", JSON.stringify(m));
}
{
  const m = matchXeroContact(acme, [], [c("10", "Acme Builders Ltd"), c("11", "Acme Builders Ltd (old)"), c("12", "acme builders ltd")]);
  check("company: two exact-name contacts -> ask with both", m.kind === "choose" && m.candidates.length === 2, JSON.stringify(m));
}
{
  const m = matchXeroContact(jane, [], [c("20", "Smith Property Group", null, { FirstName: "Jane", LastName: "Smith" })]);
  check("person: FirstName+LastName equal the customer (no company) -> auto-link", m.kind === "exact" && m.contact.contactId === "20", JSON.stringify(m));
}
{
  const m = matchXeroContact(jane, [], [c("21", "Jane Smithers")]);
  check("fuzzy only -> ask", m.kind === "choose" && m.reason.includes("similar"), JSON.stringify(m));
}
{
  const m = matchXeroContact(jane, [c("1", "Jane Smith", "jane@example.com")], [c("1", "Jane Smith", "jane@example.com")]);
  check("same contact in both searches counts once -> auto-link", m.kind === "exact", JSON.stringify(m));
}
{
  const m = matchXeroContact({ name: "New Person", company: null, email: null }, [], []);
  check("no results -> none (safe to create)", m.kind === "none", JSON.stringify(m));
}
check("normaliseName: '&' and 'and' compare equal", normaliseName("Smith & Sons") === normaliseName("smith and sons"), normaliseName("Smith & Sons"));

// --- new contact body ---------------------------------------------------------
{
  const body = buildNewXeroContact(
    { name: "Bob  Jones", company: "Acme Builders Ltd", email: " accounts@acme.example ", phone: "01234 567890" },
    { addressLine1: "1 High St", addressLine2: null, city: "Leeds", postcode: "LS1 1AA" }
  );
  check("new contact: Name is the company", body.Name === "Acme Builders Ltd", body.Name);
  check("new contact: First/Last from the person", body.FirstName === "Bob" && body.LastName === "Jones", `${body.FirstName}|${body.LastName}`);
  check("new contact: email trimmed", body.EmailAddress === "accounts@acme.example", body.EmailAddress);
  check("new contact: phone", body.Phones?.[0]?.PhoneNumber === "01234 567890" && body.Phones[0].PhoneType === "DEFAULT", JSON.stringify(body.Phones));
  const a = body.Addresses?.[0];
  check("new contact: billing address as POBOX", a?.AddressType === "POBOX" && a.AddressLine1 === "1 High St" && a.City === "Leeds" && a.PostalCode === "LS1 1AA" && !("AddressLine2" in a), JSON.stringify(a));
}
{
  const body = buildNewXeroContact({ name: "Cher", company: null, email: null, phone: null }, null);
  check("new contact: single-word name, no company/email/phone/address", body.Name === "Cher" && body.FirstName === "Cher" && !("LastName" in body) && !("EmailAddress" in body) && !("Phones" in body) && !("Addresses" in body), JSON.stringify(body));
}
check("toCandidate: no ContactID -> null", toCandidate({ Name: "x" }) === null, "null");

if (failed) {
  console.log("\nFAILED");
  process.exit(1);
}
console.log("\nAll contact-match checks passed.");
