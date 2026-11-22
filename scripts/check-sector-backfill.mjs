// Standalone proof of the Sector Phase 1 backfill rules (section 1.4 of
// the brief), independent of the hand-written migration SQL (which this
// sandbox has no live Postgres to actually run) -- mirrors the exact same
// decision logic in plain JS against a small synthetic dataset built to
// match the brief's own required test cases (a residential customer, a
// hotel-linked customer, an office enquiry, an OTHER-type enquiry, a
// room-visit job, quotes/invoices with and without jobs), then checks
// each case lands in the right sector. Run with:
//   node scripts/check-sector-backfill.mjs
import { mapPropertyTypeToSector } from "../src/lib/sector.ts";

let failed = false;
function check(label, actual, expected) {
  if (actual === expected) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- expected ${expected}, got ${actual}`);
  }
}

// --- mapPropertyTypeToSector itself -----------------------------------
check("RESIDENTIAL -> DOMESTIC", mapPropertyTypeToSector("RESIDENTIAL"), "DOMESTIC");
check("COMMERCIAL -> COMMERCIAL", mapPropertyTypeToSector("COMMERCIAL"), "COMMERCIAL");
check("HOTEL -> COMMERCIAL", mapPropertyTypeToSector("HOTEL"), "COMMERCIAL");
check("OFFICE -> COMMERCIAL", mapPropertyTypeToSector("OFFICE"), "COMMERCIAL");
check("HOSPITAL -> COMMERCIAL", mapPropertyTypeToSector("HOSPITAL"), "COMMERCIAL");
check("OTHER with a DOMESTIC customer -> DOMESTIC", mapPropertyTypeToSector("OTHER", "DOMESTIC"), "DOMESTIC");
check("OTHER with a COMMERCIAL customer -> COMMERCIAL", mapPropertyTypeToSector("OTHER", "COMMERCIAL"), "COMMERCIAL");
check("OTHER with no customer -> DOMESTIC", mapPropertyTypeToSector("OTHER", null), "DOMESTIC");

// --- A synthetic dataset mirroring prisma/seed.ts's actual rows --------
const customers = [
  { id: "cus_jracine", name: "James Ractliffe" },
  { id: "cus_sarah", name: "Sarah Whitfield" },
  { id: "cus_riverside", name: "Riverside Hotel Group" },
];
const properties = [
  { customerId: "cus_jracine", propertyType: "RESIDENTIAL", deletedAt: null },
  { customerId: "cus_sarah", propertyType: "RESIDENTIAL", deletedAt: null },
  { customerId: "cus_sarah", propertyType: "COMMERCIAL", deletedAt: null },
];
const hotelProperties = [{ customerId: "cus_riverside" }];
const enquiries = [
  { customerId: null, propertyType: "RESIDENTIAL" }, // Michael Ogden, unlinked
  { customerId: "cus_sarah", propertyType: "COMMERCIAL" }, // Sarah's enquiry
  { customerId: null, propertyType: "RESIDENTIAL" }, // Priya Kaur, unlinked
  { customerId: null, propertyType: "OFFICE" }, // Northgate Business Park
  { customerId: null, propertyType: "OTHER" }, // Tom Fairclough, OTHER, no customer
];

function customerSector(customerId) {
  if (hotelProperties.some((h) => h.customerId === customerId)) return "COMMERCIAL";
  if (properties.some((p) => p.customerId === customerId && !p.deletedAt && ["COMMERCIAL", "HOTEL", "OFFICE", "HOSPITAL"].includes(p.propertyType))) {
    return "COMMERCIAL";
  }
  if (enquiries.some((e) => e.customerId === customerId && ["COMMERCIAL", "HOTEL", "OFFICE", "HOSPITAL"].includes(e.propertyType))) {
    return "COMMERCIAL";
  }
  return "DOMESTIC";
}

check("James Ractliffe (residential only) -> DOMESTIC customer", customerSector("cus_jracine"), "DOMESTIC");
check("Sarah Whitfield (one commercial property) -> COMMERCIAL customer", customerSector("cus_sarah"), "COMMERCIAL");
check("Riverside Hotel Group (HotelProperty link only, no Property/Enquiry) -> COMMERCIAL customer", customerSector("cus_riverside"), "COMMERCIAL");

function enquirySector(e) {
  return mapPropertyTypeToSector(e.propertyType, e.customerId ? customerSector(e.customerId) : null);
}

check("Michael Ogden enquiry (RESIDENTIAL, no customer) -> DOMESTIC", enquirySector(enquiries[0]), "DOMESTIC");
check("Sarah's enquiry (COMMERCIAL, linked to a COMMERCIAL customer) -> COMMERCIAL", enquirySector(enquiries[1]), "COMMERCIAL");
check("Priya Kaur enquiry (RESIDENTIAL, no customer) -> DOMESTIC", enquirySector(enquiries[2]), "DOMESTIC");
check("Northgate Business Park enquiry (OFFICE) -> COMMERCIAL", enquirySector(enquiries[3]), "COMMERCIAL");
check("Tom Fairclough enquiry (OTHER, no customer) -> DOMESTIC", enquirySector(enquiries[4]), "DOMESTIC");

// --- Jobs: RoomVisit beats property type beats customer -----------------
function jobSector(job) {
  if (job.hasRoomVisit) return "COMMERCIAL";
  if (job.propertyType) return mapPropertyTypeToSector(job.propertyType, customerSector(job.customerId));
  return customerSector(job.customerId);
}

check(
  "Room-visit job (no propertyId at all, but has a RoomVisit) -> COMMERCIAL",
  jobSector({ customerId: "cus_riverside", propertyType: null, hasRoomVisit: true }),
  "COMMERCIAL"
);
check(
  "Job on James's residential property -> DOMESTIC",
  jobSector({ customerId: "cus_jracine", propertyType: "RESIDENTIAL", hasRoomVisit: false }),
  "DOMESTIC"
);
check(
  "Job on Sarah's commercial property (Old Mill) -> COMMERCIAL even though mixed with her residential one",
  jobSector({ customerId: "cus_sarah", propertyType: "COMMERCIAL", hasRoomVisit: false }),
  "COMMERCIAL"
);
check(
  "Job on Sarah's residential property (Standishgate) -> DOMESTIC, despite her own COMMERCIAL default",
  jobSector({ customerId: "cus_sarah", propertyType: "RESIDENTIAL", hasRoomVisit: false }),
  "DOMESTIC"
);
check(
  "Job with no property at all -> falls back to the customer's own sector",
  jobSector({ customerId: "cus_sarah", propertyType: null, hasRoomVisit: false }),
  "COMMERCIAL"
);

// --- Quotes: job's sector, else enquiry's, else customer's --------------
function quoteSector({ jobSector, enquirySector, customerSector }) {
  return jobSector ?? enquirySector ?? customerSector;
}

check("Quote with a job -> the job's sector", quoteSector({ jobSector: "DOMESTIC", enquirySector: "COMMERCIAL", customerSector: "COMMERCIAL" }), "DOMESTIC");
check("Quote with an enquiry but no job -> the enquiry's sector", quoteSector({ jobSector: null, enquirySector: "COMMERCIAL", customerSector: "DOMESTIC" }), "COMMERCIAL");
check("Quote with neither a job nor an enquiry -> the customer's sector", quoteSector({ jobSector: null, enquirySector: null, customerSector: "COMMERCIAL" }), "COMMERCIAL");

// --- Invoices: job's sector, else customer's -----------------------------
function invoiceSector({ jobSector, customerSector }) {
  return jobSector ?? customerSector;
}

check("Invoice with a job -> the job's sector", invoiceSector({ jobSector: "COMMERCIAL", customerSector: "DOMESTIC" }), "COMMERCIAL");
check("Invoice with no job -> the customer's sector", invoiceSector({ jobSector: null, customerSector: "DOMESTIC" }), "DOMESTIC");

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
