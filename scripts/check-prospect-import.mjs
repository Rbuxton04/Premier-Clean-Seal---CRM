// Standalone proof of src/lib/prospect-import.ts (Phase 4B, section 3) --
// CSV parsing (quotes, commas and line breaks in fields, BOM, CRLF,
// semicolons), column mapping from the header row, row validation, the
// duplicate check (name + postcode and contact email, against prospects,
// hotels, customers and earlier rows in the file), and what "merge" fills.
// Run with: node --experimental-strip-types scripts/check-prospect-import.mjs
import {
  parseCsv, guessMapping, buildImportRows, parseProspectType, normaliseOrgName, normalisePostcode, findImportDuplicates, defaultDecision, mergeFill, shouldAddContact,
} from "../src/lib/prospect-import.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("Parsing");
{
  const t = parseCsv('\uFEFFName,Notes\r\n"Smith, Jones & Co","Line one\nline two"\r\n"Say ""hi""",x\r\n\r\n,,\r\n');
  check("BOM stripped, header read", eq(t[0], ["Name", "Notes"]), JSON.stringify(t[0]));
  check("comma inside quotes kept in one field", t[1][0] === "Smith, Jones & Co", t[1][0]);
  check("line break inside quotes kept", t[1][1] === "Line one\nline two", JSON.stringify(t[1][1]));
  check('doubled "" becomes one quote', t[2][0] === 'Say "hi"', t[2][0]);
  check("blank and comma-only lines dropped", t.length === 3, String(t.length));
  const semi = parseCsv("Name;Town\nThe Grand;Leeds");
  check("semicolon-separated file (Excel, some locales)", eq(semi[1], ["The Grand", "Leeds"]), JSON.stringify(semi));
  const noEol = parseCsv('a,b\n1,""');
  check("last line with no newline and an empty quoted field", eq(noEol[1], ["1", ""]), JSON.stringify(noEol));
}

console.log("Column mapping");
{
  const m = guessMapping(["Hotel Name", "Contact", "Job Title", "E-mail", "Tel", "Town/City", "County", "Post Code", "Bedrooms", "Website", "Comments"]);
  check("organisation from 'Hotel Name'", m.name === 0, String(m.name));
  check("contact name from 'Contact'", m.contactName === 1, String(m.contactName));
  check("role from 'Job Title'", m.contactRole === 2, String(m.contactRole));
  check("email from 'E-mail'", m.contactEmail === 3, String(m.contactEmail));
  check("phone from 'Tel'", m.contactPhone === 4, String(m.contactPhone));
  check("town from 'Town/City'", m.town === 5, String(m.town));
  check("region from 'County'", m.region === 6, String(m.region));
  check("postcode from 'Post Code'", m.postcode === 7, String(m.postcode));
  check("rooms from 'Bedrooms'", m.rooms === 8, String(m.rooms));
  check("notes from 'Comments'", m.notes === 10, String(m.notes));
  const m2 = guessMapping(["Name", "Company", "Email"]);
  check("'Name' next to 'Company' -> Name is the contact, Company the organisation", m2.name === 1 && m2.contactName === 0, JSON.stringify(m2));
  const m3 = guessMapping(["First name", "Surname", "Organisation", "Unrelated"]);
  check("first + last name columns", m3.contactFirstName === 0 && m3.contactLastName === 1 && m3.name === 2, JSON.stringify(m3));
  check("unknown column not mapped", !Object.values(m3).includes(3), JSON.stringify(m3));
}

console.log("Prospect type from text");
check("'Hotel' -> HOTEL", parseProspectType("Hotel", "OTHER") === "HOTEL");
check("'Hotel group' -> HOTEL_GROUP", parseProspectType("Hotel group", "OTHER") === "HOTEL_GROUP");
check("'Housing association' -> HOUSING_PROVIDER (not a hotel group)", parseProspectType("Housing association", "OTHER") === "HOUSING_PROVIDER");
check("'Housing group' -> HOUSING_PROVIDER", parseProspectType("Housing group", "OTHER") === "HOUSING_PROVIDER");
check("'FM company' -> FACILITIES_MANAGER", parseProspectType("FM company", "OTHER") === "FACILITIES_MANAGER");
check("'Main contractor' -> MAIN_CONTRACTOR", parseProspectType("Main contractor", "OTHER") === "MAIN_CONTRACTOR");
check("'Dinner club' is not a hotel ('inn' inside a word)", parseProspectType("Dinner club", "OTHER") === "OTHER");
check("'Lobby bar' is not a hotel ('bb' inside a word)", parseProspectType("Lobby bar", "OTHER") === "OTHER");
check("'B&B' -> HOTEL", parseProspectType("B&B", "OTHER") === "HOTEL");
check("enum code accepted as typed", parseProspectType("LETTING_AGENT", "OTHER") === "LETTING_AGENT");
check("blank -> the file's chosen type", parseProspectType("", "HOTEL") === "HOTEL");

console.log("Rows");
const csv = [
  "Hotel Name,Contact,Email,Phone,Town,Post Code,Bedrooms,Value",
  "The Grand Hotel,Sarah Jones,SARAH@GRAND.example,0113 496 0000,Leeds,ls1 4ab,120,\"£12,500\"",
  ",Nobody,nobody@example.com,,,,,",
  "Riverside Inn,,bad-email,,York,YO1 7HH,lots,",
  "Grand Hotel Ltd,Sam,sam@other.example,,Leeds,LS14AB,,",
  "Brand New Hotel,Pat,sarah@grand.example,,Hull,HU1 1AA,,",
  "Seaview Lodge,,,,,,,",
].join("\n");
const table = parseCsv(csv);
const rows = buildImportRows(table, guessMapping(table[0]), "HOTEL");
check("one row per data line, line numbers from the file", eq(rows.map((r) => r.line), [2, 3, 4, 5, 6, 7]), JSON.stringify(rows.map((r) => r.line)));
check("postcode upper-cased", rows[0].postcode === "LS1 4AB", rows[0].postcode);
check("email lower-cased", rows[0].contact?.email === "sarah@grand.example", rows[0].contact?.email);
check("rooms parsed", rows[0].rooms === 120, String(rows[0].rooms));
check("'£12,500' -> 12500", rows[0].estimatedAnnualValue === 12500, String(rows[0].estimatedAnnualValue));
check("no name -> error (row can't import)", rows[1].errors.length === 1, JSON.stringify(rows[1].errors));
check("bad email dropped with a warning, row still imports", rows[2].contact === null && rows[2].errors.length === 0 && rows[2].warnings.some((w) => w.includes("Email")), JSON.stringify(rows[2]));
check("non-numeric rooms dropped with a warning", rows[2].rooms === null && rows[2].warnings.some((w) => w.includes("Rooms")), JSON.stringify(rows[2].warnings));
check("no contact details -> no contact", rows[5].contact === null, JSON.stringify(rows[5].contact));
check("type from the file's choice when no Type column", rows.every((r) => r.type === "HOTEL"), JSON.stringify(rows.map((r) => r.type)));

console.log("Duplicate check");
check("normalised name ignores 'The', 'Ltd', case and punctuation", normaliseOrgName("The Grand Hotel") === normaliseOrgName("GRAND HOTEL LTD."), `${normaliseOrgName("The Grand Hotel")} / ${normaliseOrgName("GRAND HOTEL LTD.")}`);
check("'&' and 'and' match", normaliseOrgName("Smith & Jones") === normaliseOrgName("Smith and Jones"));
check("postcode ignores spaces and case", normalisePostcode("ls1 4ab") === normalisePostcode("LS14AB"));
const existing = [
  { kind: "HOTEL", id: "h1", name: "Grand Hotel", postcode: "LS1 4AB", emails: [] },
  { kind: "CUSTOMER", id: "c1", name: "Riverside Inn Ltd", postcode: "YO17HH", emails: ["accounts@riverside.example"] },
  { kind: "PROSPECT", id: "p1", name: "Somewhere Else", postcode: "M1 1AA", emails: ["sarah@grand.example"] },
];
const dups = findImportDuplicates(rows, existing);
check("Grand Hotel matches the prospect by email first, then the hotel by name+postcode", eq(dups[0].map((d) => `${d.kind}:${d.reason}`), ["PROSPECT:EMAIL", "HOTEL:NAME_POSTCODE"]), JSON.stringify(dups[0]));
check("a row with errors matches nothing", dups[1].length === 0, JSON.stringify(dups[1]));
check("Riverside Inn matches the customer by name+postcode ('Ltd' ignored)", eq(dups[2].map((d) => `${d.kind}:${d.id}`), ["CUSTOMER:c1"]), JSON.stringify(dups[2]));
check("'Grand Hotel Ltd' (LS14AB) matches the earlier row 2 in the file and the hotel", dups[3].some((d) => d.kind === "FILE" && d.line === 2) && dups[3].some((d) => d.kind === "HOTEL"), JSON.stringify(dups[3]));
check("same email as an earlier row is caught", dups[4].some((d) => d.kind === "FILE" && d.line === 2 && d.reason === "EMAIL"), JSON.stringify(dups[4]));
check("no postcode and no email -> nothing to match on", dups[5].length === 0, JSON.stringify(dups[5]));
check("default: match -> merge, clean -> add, error -> skip", eq(rows.map((r, i) => defaultDecision(r, dups[i])), ["merge", "skip", "merge", "merge", "merge", "add"]), JSON.stringify(rows.map((r, i) => defaultDecision(r, dups[i]))));

console.log("Merge");
{
  const cur = { town: "Leeds", region: null, postcode: null, website: "https://grand.example", rooms: null, estimatedAnnualValue: null, notes: "Met at expo" };
  const fill = mergeFill(cur, { ...rows[0], region: "West Yorkshire", notes: "From list" });
  check("fills only blank fields", eq(Object.keys(fill).sort(), ["estimatedAnnualValue", "notes", "postcode", "region", "rooms"]), JSON.stringify(fill));
  check("never overwrites town / website", fill.town === undefined && fill.website === undefined, JSON.stringify(fill));
  check("notes appended, not replaced", fill.notes === "Met at expo\n\nFrom list", JSON.stringify(fill.notes));
  check("same notes twice not appended again", mergeFill({ ...cur, notes: "From list" }, { ...rows[0], notes: "From list" }).notes === undefined);
  check("contact with an email already there -> not added", shouldAddContact(rows[0], [{ name: "S Jones", email: "Sarah@Grand.example" }]) === false);
  check("new contact -> added", shouldAddContact(rows[0], [{ name: "Reception", email: "info@grand.example" }]) === true);
  check("same name, no email on file -> not added again", shouldAddContact({ ...rows[0], contact: { name: "Sarah Jones", role: null, email: null, phone: null } }, [{ name: "sarah jones", email: null }]) === false);
}

if (failed) {
  console.log("\nSome checks FAILED");
  process.exit(1);
}
console.log("\nAll prospect import checks passed");
