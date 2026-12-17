import Link from "next/link";
import { ArrowDown, ArrowUp, Download, FileUp, Hotel, LayoutGrid, List, Plus } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ProspectTypeIcon } from "@/components/outreach/prospect-type-icon";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { cn, formatGBP } from "@/lib/utils";
import { lastActivityPhrase, prospectStageLabels, prospectTypeLabels, prospectTypes } from "@/lib/outreach-rules";
import { listAssignees } from "@/services/follow-up.service";
import { listCustomerOptionsForProspects, listProspectRegions, listProspects, type ProspectCard } from "@/services/prospect.service";
import { OutreachBoard } from "./outreach-board";
import { filtersFrom, type OutreachSearch as Search } from "./filters";

export const dynamic = "force-dynamic";

// Phase 4B, section 3 -- the outreach board and list. Filters are plain GET
// params so a filtered view can be bookmarked and the CSV export uses the
// same ones. Deliberately not sector-filtered: every prospect is commercial.

const sortKeys = ["name", "type", "stage", "town", "contact", "last", "next", "value", "owner"] as const;
type SortKey = (typeof sortKeys)[number];
const sortLabels: Record<SortKey, string> = { name: "Prospect", type: "Type", stage: "Stage", town: "Town", contact: "Contact", last: "Last contact", next: "Next action", value: "Est. value", owner: "Owner" };

function sortValue(c: ProspectCard, k: SortKey): string | number | null {
  switch (k) {
    case "name": return c.name.toLowerCase();
    case "type": return prospectTypeLabels[c.type];
    case "stage": return prospectStageLabels[c.column];
    case "town": return c.town?.toLowerCase() ?? null;
    case "contact": return c.primaryContact?.name.toLowerCase() ?? null;
    case "last": return c.lastContact?.date ?? null;
    case "next": return c.nextActionDate;
    case "value": return c.estimatedAnnualValue;
    case "owner": return c.ownerName?.toLowerCase() ?? null;
  }
}

function sortCards(cards: ProspectCard[], k: SortKey, dir: "asc" | "desc"): ProspectCard[] {
  const m = dir === "asc" ? 1 : -1;
  return [...cards].sort((a, b) => {
    const x = sortValue(a, k), y = sortValue(b, k);
    if (x == null && y == null) return a.name.localeCompare(b.name);
    if (x == null) return 1; // blanks always last
    if (y == null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * m || a.name.localeCompare(b.name);
  });
}

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function OutreachPage({ searchParams }: { searchParams: Search }) {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "read"))) return <p className="p-4 text-sm">You don&apos;t have access to outreach.</p>;
  const filters = filtersFrom(searchParams);
  const view = searchParams.view === "list" ? "list" : "board";
  const sort = (sortKeys.find((k) => k === searchParams.sort) ?? "next") as SortKey;
  const dir = searchParams.dir === "desc" ? "desc" : "asc";
  const [{ cards, today }, regions, owners, customers, canCreate] = await Promise.all([
    listProspects(filters),
    listProspectRegions(),
    listAssignees(),
    listCustomerOptionsForProspects(),
    can(user.roles, "prospects", "create"),
  ]);
  const filtered = Boolean(filters.type || filters.region || filters.ownerId || filters.needsAction || filters.q);

  const qs = (over: Partial<Search>) => {
    const p = new URLSearchParams();
    const merged = { ...searchParams, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const exportQs = qs({ view: undefined, sort: undefined, dir: undefined });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Outreach</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          <p className="mt-2 text-sm text-muted-foreground">Hotels, facilities managers and contractors you&apos;re chasing. Log every email and call -- the next step is set for you.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <>
              <Button asChild size="sm"><Link href="/outreach/new"><Plus className="h-3.5 w-3.5" /> New prospect</Link></Button>
              <Button asChild size="sm" variant="outline"><Link href="/outreach/add-hotels"><Hotel className="h-3.5 w-3.5" /> Add hotels</Link></Button>
              <Button asChild size="sm" variant="outline"><Link href="/outreach/import"><FileUp className="h-3.5 w-3.5" /> Import CSV</Link></Button>
            </>
          )}
          <a href={`/api/outreach/export${exportQs}`} className="inline-flex h-9 items-center gap-1 px-2 text-sm text-primary hover:underline"><Download className="h-3.5 w-3.5" /> Export CSV</a>
        </div>
      </div>

      <form className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto_auto]" role="search" aria-label="Filter prospects">
        <input type="hidden" name="view" value={view === "list" ? "list" : ""} />
        <div>
          <label className="sr-only" htmlFor="oq">Search</label>
          <Input id="oq" name="q" defaultValue={searchParams.q} placeholder="Search name, town, contact" />
        </div>
        <div>
          <label className="sr-only" htmlFor="otype">Type</label>
          <Select id="otype" name="type" defaultValue={filters.type ?? ""}>
            <option value="">All types</option>
            {prospectTypes.map((t) => <option key={t} value={t}>{prospectTypeLabels[t]}</option>)}
          </Select>
        </div>
        <div>
          <label className="sr-only" htmlFor="oregion">Region</label>
          <Select id="oregion" name="region" defaultValue={filters.region ?? ""}>
            <option value="">All regions</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        <div>
          <label className="sr-only" htmlFor="oowner">Owner</label>
          <Select id="oowner" name="owner" defaultValue={filters.ownerId ?? ""}>
            <option value="">Anyone</option>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </div>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="needs" value="1" defaultChecked={filters.needsAction} className="h-4 w-4" /> Needs action today
        </label>
        <div className="flex gap-2">
          <Button type="submit" size="sm" variant="outline">Filter</Button>
          {filtered && <Button asChild size="sm" variant="ghost"><Link href={view === "list" ? "/outreach?view=list" : "/outreach"}>Clear</Link></Button>}
        </div>
      </form>

      <nav className="flex items-center gap-2" aria-label="View">
        <Link href={qs({ view: undefined })} aria-current={view === "board" ? "page" : undefined} className={cn("inline-flex h-9 items-center gap-1 rounded-full border px-3 text-xs font-medium", view === "board" ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent")}>
          <LayoutGrid className="h-3.5 w-3.5" /> Board
        </Link>
        <Link href={qs({ view: "list" })} aria-current={view === "list" ? "page" : undefined} className={cn("inline-flex h-9 items-center gap-1 rounded-full border px-3 text-xs font-medium", view === "list" ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent")}>
          <List className="h-3.5 w-3.5" /> List
        </Link>
        <span className="text-xs text-muted-foreground">{cards.length} prospect{cards.length === 1 ? "" : "s"}</span>
      </nav>

      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {filtered ? "Nothing matches those filters." : <>No prospects yet. {canCreate && <><Link href="/outreach/add-hotels" className="text-primary underline">Add your hotels</Link>, <Link href="/outreach/import" className="text-primary underline">import a list</Link> or <Link href="/outreach/new" className="text-primary underline">add one</Link>.</>}</>}
        </p>
      ) : view === "board" ? (
        <OutreachBoard key={JSON.stringify(filters)} cards={cards} today={today} customers={customers} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-muted/50 text-left text-xs">
              <tr>
                {sortKeys.map((k) => {
                  const active = sort === k;
                  const nextDir = active && dir === "asc" ? "desc" : "asc";
                  return (
                    <th key={k} scope="col" className="px-3 py-2 font-medium" aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                      <Link href={qs({ view: "list", sort: k, dir: nextDir })} className="inline-flex items-center gap-1 hover:underline">
                        {sortLabels[k]} {active && (dir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />)}
                      </Link>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sortCards(cards, sort, dir).map((c) => {
                const overdue = c.nextActionDate != null && c.nextActionDate < today;
                return (
                  <tr key={c.id} className="border-t">
                    <td className="px-3 py-2 font-medium"><Link href={`/outreach/${c.id}`} className="text-primary hover:underline">{c.name}</Link></td>
                    <td className="px-3 py-2"><span className="inline-flex items-center gap-1"><ProspectTypeIcon type={c.type} className="h-3.5 w-3.5 text-brand-plum" /> {prospectTypeLabels[c.type]}</span></td>
                    <td className="px-3 py-2"><Badge variant={c.column === "WON" ? "success" : c.column === "LOST" ? "danger" : c.column === "NOT_NOW" ? "secondary" : "outline"}>{prospectStageLabels[c.column]}</Badge></td>
                    <td className="px-3 py-2">{c.town ?? "—"}</td>
                    <td className="px-3 py-2">{c.primaryContact?.name ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{lastActivityPhrase(c.lastContact, today)}</td>
                    <td className={cn("px-3 py-2", overdue && "font-semibold text-destructive")}>{c.nextActionDate ? `${overdue ? "Overdue · " : ""}${fmtDay(c.nextActionDate)}` : "—"}</td>
                    <td className="px-3 py-2">{c.estimatedAnnualValue != null ? formatGBP(c.estimatedAnnualValue) : "—"}</td>
                    <td className="px-3 py-2">{c.ownerName ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
