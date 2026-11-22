"use server";

import { parseAndSearch, runSearch, type SearchOutcome } from "@/services/search.service";
import { searchQuerySchema, type SearchQuery } from "@/validators/search";
import { getSectorFilter } from "@/lib/sector-filter";

export async function aiSearchAction(question: string): Promise<SearchOutcome> {
  const sector = await getSectorFilter();
  return parseAndSearch(question, sector ?? undefined);
}

export async function structuredSearchAction(input: SearchQuery): Promise<SearchOutcome> {
  const parsed = searchQuerySchema.safeParse(input);
  const query: SearchQuery = parsed.success ? parsed.data : { entity: "jobs", filters: {} };
  const sector = await getSectorFilter();
  return { query, results: await runSearch(query, undefined, sector ?? undefined), understood: true };
}
