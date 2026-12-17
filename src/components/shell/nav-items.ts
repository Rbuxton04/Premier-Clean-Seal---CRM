import {
  LayoutDashboard, Inbox, Users, FileText, Wrench, CalendarDays,
  Images, FolderOpen, Layers, Receipt, ShieldCheck, Megaphone, Sparkles, Search, Map, PoundSterling, Building2, FileBadge, Ruler,
  Palmtree, Sun, ListTodo, Handshake, Target,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Role } from "@prisma/client";

// roles, when set, restricts an item to those roles only (checked before the
// TECHNICIAN allow-list below) — used for the finance-scoped ACCOUNTANT role
// so it doesn't need its own parallel filtering scheme.
export type NavItem = { href: string; label: string; icon: LucideIcon; roles?: Role[]; operativeOnly?: boolean };
export type NavGroup = { heading: string | null; items: NavItem[] };

// Single source of truth for the nav, shared by the desktop sidebar and the
// mobile drawer so the two never drift out of sync.
export const navGroups: NavGroup[] = [
  {
    heading: null,
    items: [
      // Phase 3, section 5 -- shown to anyone who "works on the tools", whatever their roles.
      { href: "/my-day", label: "My day", icon: Sun, operativeOnly: true },
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      // Phase 4A, section 1 -- badge = the user's own overdue + due today.
      { href: "/follow-ups", label: "Follow-ups", icon: ListTodo },
    ],
  },
  {
    heading: "SALES",
    items: [
      { href: "/enquiries", label: "Enquiries", icon: Inbox },
      { href: "/customers", label: "Customers", icon: Users },
      { href: "/quotes", label: "Quotes", icon: FileText },
      { href: "/drawings", label: "Drawings", icon: Ruler },
    ],
  },
  {
    heading: "OPERATIONS",
    items: [
      { href: "/jobs", label: "Jobs", icon: Wrench },
      { href: "/properties", label: "Properties", icon: Building2 },
      { href: "/calendar", label: "Calendar", icon: CalendarDays },
      { href: "/map", label: "Map", icon: Map },
      // Phase 3 -- Admin/Office manage everyone's; technicians add their own holidays (allow-list below).
      { href: "/days-off", label: "Days off", icon: Palmtree, roles: ["ADMIN", "OFFICE"] },
    ],
  },
  {
    heading: "RECORDS",
    items: [
      { href: "/gallery", label: "Gallery", icon: Images },
      { href: "/documents", label: "Documents", icon: FolderOpen },
      { href: "/invoices", label: "Invoices", icon: Receipt },
      { href: "/warranties", label: "Warranties", icon: ShieldCheck },
      { href: "/certifications", label: "Certifications", icon: FileBadge },
      { href: "/materials", label: "Materials", icon: Layers },
    ],
  },
  {
    heading: "FINANCE",
    items: [{ href: "/finance", label: "Finance", icon: PoundSterling, roles: ["ADMIN", "OFFICE", "ACCOUNTANT"] }],
  },
  {
    heading: "GROWTH",
    items: [
      { href: "/marketing", label: "Marketing", icon: Megaphone },
      // Phase 4A, section 3.
      { href: "/partners", label: "Partners", icon: Handshake },
      // Phase 4B, section 3 -- commercial outreach board.
      { href: "/outreach", label: "Outreach", icon: Target, roles: ["ADMIN", "OFFICE", "ESTIMATOR", "SALES", "READONLY"] },
      { href: "/insights", label: "Insights", icon: Sparkles },
      { href: "/search", label: "AI Search", icon: Search },
    ],
  },
];

// TECHNICIAN's day-to-day is assigned jobs + completion — the rest of the
// nav (customers, quotes, invoices, marketing, etc.) is office/admin territory.
// Map is included since "Plan my day" + navigation hand-off is squarely a
// technician, on-the-phone feature. Properties is included too -- marking a
// hotel corridor's rooms done/snag/no-access as the day's work happens is
// exactly the field use case this feature is built for. Certifications is
// included read-only so a technician can check their own CSCS/DBS expiry.
const TECHNICIAN_ALLOWED_HREFS = new Set(["/my-day", "/follow-ups", "/jobs", "/properties", "/certifications", "/calendar", "/map", "/gallery", "/documents", "/days-off"]);

/** Single-role visibility rule that visibleNavGroups() unions across all of a user's roles — most-permissive wins. */
function roleCanSeeItem(role: Role, item: NavItem): boolean {
  if (role === "TECHNICIAN") return TECHNICIAN_ALLOWED_HREFS.has(item.href);
  if (item.roles) return item.roles.includes(role);
  // ACCOUNTANT is read-only and finance-scoped -- every item without its own
  // roles allow-list (i.e. everything except Finance above) is hidden for
  // it, same effect as the TECHNICIAN allow-list above but expressed the
  // other way round since ACCOUNTANT's nav is the smaller list.
  return role !== "ACCOUNTANT";
}

// Roles are additive: an item shows if ANY of the user's roles would show it
// on its own (e.g. ADMIN + TECHNICIAN sees the full admin nav, not the
// technician-restricted one, since ADMIN alone already grants everything).
/** Per-href counts shown as a pill next to a nav item (e.g. follow-ups due). */
export type NavBadges = Record<string, number>;

export function visibleNavGroups(roles: Role[], isOperative = false): NavGroup[] {
  return navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => (item.operativeOnly ? isOperative : roles.some((role) => roleCanSeeItem(role, item)))),
    }))
    .filter((group) => group.items.length > 0);
}
