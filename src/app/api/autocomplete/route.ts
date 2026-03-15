import { NextRequest, NextResponse } from "next/server";

const GEOAPIFY_KEY = process.env.GEOAPIFY_API_KEY;
const AUTOCOMPLETE_URL = "https://api.geoapify.com/v1/geocode/autocomplete";
const GEOCODE_SEARCH_URL = "https://api.geoapify.com/v1/geocode/search";

export type AutocompleteSuggestion = {
  label: string;
  city?: string;
  state?: string;
  country?: string;
};

function buildLabel(parts: {
  name?: string;
  city?: string;
  state?: string;
  country?: string;
  formatted?: string;
}): string {
  const { name, city, state, country, formatted } = parts;
  const raw = [name || city, city && city !== name ? city : null, state, country]
    .filter(Boolean) as string[];
  const deduped: string[] = [];
  for (const part of raw) {
    const p = part.trim();
    if (p && deduped[deduped.length - 1]?.toLowerCase() !== p.toLowerCase()) {
      deduped.push(p);
    }
  }
  const label = deduped.join(", ");
  return label || (formatted ? collapseDuplicateParts(formatted) : "Unknown");
}

function collapseDuplicateParts(s: string): string {
  const parts = s.split(",").map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (p && out[out.length - 1]?.toLowerCase() !== p.toLowerCase()) out.push(p);
  }
  return out.join(", ");
}

function normalizeKey(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ");
}

function firstPart(label: string): string {
  const i = label.indexOf(",");
  return (i === -1 ? label : label.slice(0, i)).trim().toLowerCase();
}

function matchesQuery(label: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  const first = firstPart(label);
  return first.startsWith(q) || first.includes(q) || label.toLowerCase().startsWith(q);
}

function sortByRelevance(suggestions: AutocompleteSuggestion[], query: string): void {
  const q = query.trim().toLowerCase();
  suggestions.sort((a, b) => {
    const aFirst = firstPart(a.label);
    const bFirst = firstPart(b.label);
    const aExact = aFirst === q;
    const bExact = bFirst === q;
    if (aExact && !bExact) return -1;
    if (!aExact && bExact) return 1;
    const aStarts = aFirst.startsWith(q);
    const bStarts = bFirst.startsWith(q);
    if (aStarts && !bStarts) return -1;
    if (!aStarts && bStarts) return 1;
    return aFirst.localeCompare(bFirst);
  });
}

export async function GET(req: NextRequest) {
  if (!GEOAPIFY_KEY) {
    return NextResponse.json(
      { error: "GEOAPIFY_API_KEY is not configured." },
      { status: 500 },
    );
  }

  const q = req.nextUrl.searchParams.get("q")?.trim();
  if (!q || q.length < 2) {
    return NextResponse.json({ suggestions: [] });
  }

  const seen = new Set<string>();
  const suggestions: AutocompleteSuggestion[] = [];

  try {
    const params = new URLSearchParams({
      text: q,
      format: "json",
      limit: "12",
      apiKey: GEOAPIFY_KEY,
    });

    const [autoRes, searchRes] = await Promise.all([
      fetch(`${AUTOCOMPLETE_URL}?${params}`),
      fetch(`${GEOCODE_SEARCH_URL}?${params}`),
    ]);

    const autoData = autoRes.ok
      ? ((await autoRes.json()) as { features?: { properties?: Record<string, string> }[] })
      : { features: [] };
    const searchData = searchRes.ok
      ? ((await searchRes.json()) as { results?: Record<string, unknown>[] })
      : { results: [] };

    for (const f of autoData.features ?? []) {
      const p = f.properties ?? {};
      const label = buildLabel({
        name: p.name ?? p.address_line1,
        city: p.city,
        state: p.state,
        country: p.country,
        formatted: p.formatted,
      });
      const key = normalizeKey(label);
      if (key && !seen.has(key)) {
        seen.add(key);
        suggestions.push({
          label,
          city: (p.city || p.name) || undefined,
          state: p.state || undefined,
          country: p.country || undefined,
        });
      }
    }

    for (const r of searchData.results ?? []) {
      const p = r as { city?: string; state?: string; country?: string; formatted?: string; name?: string };
      const label = buildLabel({
        name: p.name,
        city: p.city,
        state: p.state,
        country: p.country,
        formatted: p.formatted,
      });
      const key = normalizeKey(label);
      if (key && !seen.has(key)) {
        seen.add(key);
        suggestions.push({
          label,
          city: (p.city || p.name) || undefined,
          state: p.state || undefined,
          country: p.country || undefined,
        });
      }
    }

    const filtered = suggestions.filter((s) => matchesQuery(s.label, q));
    sortByRelevance(filtered, q);
    return NextResponse.json({ suggestions: filtered.slice(0, 12) });
  } catch {
    return NextResponse.json({ suggestions: [] });
  }
}
