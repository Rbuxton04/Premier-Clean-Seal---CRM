// Standalone proof of src/lib/outreach-templates.ts (Phase 4B, section 3) --
// placeholders, fallbacks, the mailto: link ("Open in email" must open with
// the right subject and body), and settings normalisation.
// Run with: node --experimental-strip-types scripts/check-outreach-templates.mjs
import {
  renderOutreachTemplate, mailtoHref, normaliseOutreachTemplates, defaultOutreachTemplates, unknownPlaceholders, normaliseWeeklyTargets,
} from "../src/lib/outreach-templates.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const d = { contactName: "Sarah Jones", prospectName: "The Grand Hotel", rooms: 120, ownerName: "Roman" };
console.log("Placeholders:");
check("all five filled", renderOutreachTemplate("{contactName}|{firstName}|{prospectName}|{rooms}|{ownerName}", d) === "Sarah Jones|Sarah|The Grand Hotel|120|Roman", renderOutreachTemplate("{contactName}|{firstName}|{prospectName}|{rooms}|{ownerName}", d));
check("no contact -> 'Hi there,'", renderOutreachTemplate("Hi {firstName},", { ...d, contactName: null }) === "Hi there,", "");
check("no rooms -> 'your rooms'", renderOutreachTemplate("{rooms} rooms", { ...d, rooms: null }) === "your rooms", "");
check("no owner -> company name", renderOutreachTemplate("{ownerName}", { ...d, ownerName: null }) === "Premier Clean & Seal", "");
check("unknown placeholder left as typed", renderOutreachTemplate("Hi {frstName}", d) === "Hi {frstName}", "");
check("unknownPlaceholders finds typos only", JSON.stringify(unknownPlaceholders("{firstName} {frstName} {rooms} {foo} {foo}")) === JSON.stringify(["frstName", "foo"]), JSON.stringify(unknownPlaceholders("{firstName} {frstName} {rooms} {foo}")));
check("default intro uses no unknown placeholders", defaultOutreachTemplates.every((t) => unknownPlaceholders(t.subject + t.body).length === 0), "");
const intro = defaultOutreachTemplates[0];
const body = renderOutreachTemplate(intro.body, d);
check("default intro: 'Hi Sarah,' and '120 rooms at The Grand Hotel'", body.startsWith("Hi Sarah,") && body.includes("With 120 rooms at The Grand Hotel") && body.includes("Roman\nPremier Clean & Seal"), body.slice(0, 80));

console.log("Open in email (mailto):");
const subject = renderOutreachTemplate(intro.subject, d);
const href = mailtoHref("sarah@grand.example", subject, body);
check("starts mailto:sarah@grand.example?subject=", href.startsWith("mailto:sarah@grand.example?subject="), href.slice(0, 60));
const q = new URLSearchParams(href.slice(href.indexOf("?") + 1));
check("subject decodes exactly", q.get("subject") === "Bathroom resealing for The Grand Hotel", q.get("subject"));
check("body decodes exactly (line breaks as CRLF)", q.get("body") === body.replace(/\n/g, "\r\n"), JSON.stringify(q.get("body")?.slice(0, 40)));
check("spaces are %20, never '+'", !href.includes("+") && href.includes("%20"), "");
check("& in the body is escaped (doesn't cut the body short)", href.includes("Clean%20%26%20Seal"), "");
check("line breaks are %0D%0A", href.includes("%0D%0A"), "");
check("no address -> mailto:?subject=...", mailtoHref(null, "Hi", "There").startsWith("mailto:?subject=Hi&body=There"), mailtoHref(null, "Hi", "There"));
check("address with + is encoded", mailtoHref("a+b@x.example", "s", "b").startsWith("mailto:a%2Bb@x.example?"), mailtoHref("a+b@x.example", "s", "b"));

console.log("Settings:");
check("null -> the three defaults", normaliseOutreachTemplates(null).length === 3 && normaliseOutreachTemplates(null)[0].name === "Hotel introduction", "");
check("names: introduction, follow-up after call, after site visit", defaultOutreachTemplates.map((t) => t.name).join("|") === "Hotel introduction|Follow-up after call|After site visit", "");
const norm = normaliseOutreachTemplates([{ name: "A", subject: "s", body: "b" }, { name: "A", subject: "s2", body: "b2" }, { name: "", body: "x" }, { name: "Empty", body: "  " }, "junk"]);
check("broken entries dropped, duplicate keys made unique", norm.length === 2 && norm[0].key === "a" && norm[1].key === "a-2", JSON.stringify(norm));
check("all broken -> defaults", normaliseOutreachTemplates([{ name: "" }]).length === 3, "");
check("targets blank by default", JSON.stringify(normaliseWeeklyTargets(null)) === JSON.stringify({ emails: null, calls: null, conversations: null, visits: null, converted: null }), "");
check("targets keep positive whole numbers only", JSON.stringify(normaliseWeeklyTargets({ emails: 20, calls: 0, conversations: -1, visits: 2.5, converted: "3" })) === JSON.stringify({ emails: 20, calls: null, conversations: null, visits: null, converted: null }), JSON.stringify(normaliseWeeklyTargets({ emails: 20, calls: 0 })));

if (failed) {
  console.log("\nSome outreach template checks FAILED.");
  process.exit(1);
}
console.log("\nAll outreach template checks passed.");
