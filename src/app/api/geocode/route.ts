import { NextRequest, NextResponse } from "next/server";

const GEOAPIFY_KEY = process.env.GEOAPIFY_API_KEY;
const GEOCODE_URL = "https://api.geoapify.com/v1/geocode/search";

export type GeocodedPlace = {
  name: string;
  lat: number;
  lon: number;
};

export async function POST(req: NextRequest) {
  if (!GEOAPIFY_KEY) {
    return NextResponse.json(
      { error: "GEOAPIFY_API_KEY is not configured." },
      { status: 500 },
    );
  }

  let body: { placeNames: string[]; biasLocation?: string };
  try {
    body = (await req.json()) as { placeNames: string[]; biasLocation?: string };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const { placeNames, biasLocation } = body;
  if (!Array.isArray(placeNames) || placeNames.length === 0) {
    return NextResponse.json(
      { error: "Body must include 'placeNames' (non-empty array)." },
      { status: 400 },
    );
  }

  let biasCoords: { lat: number; lon: number } | null = null;
  if (biasLocation?.trim()) {
    const params = new URLSearchParams({
      text: biasLocation.trim(),
      format: "json",
      limit: "1",
      apiKey: GEOAPIFY_KEY,
    });
    const res = await fetch(`${GEOCODE_URL}?${params}`);
    if (res.ok) {
      const data = (await res.json()) as { results?: { lat: number; lon: number }[] };
      const first = data.results?.[0];
      if (first?.lat != null && first?.lon != null) {
        biasCoords = { lat: first.lat, lon: first.lon };
      }
    }
  }

  const results: GeocodedPlace[] = [];

  for (const name of placeNames.slice(0, 20)) {
    const text = encodeURIComponent(name.trim());
    if (!text) continue;
    try {
      const params = new URLSearchParams({
        text: name.trim(),
        format: "json",
        limit: "1",
        apiKey: GEOAPIFY_KEY,
      });
      if (biasCoords) {
        params.set("bias", `proximity:${biasCoords.lon},${biasCoords.lat}`);
      }
      const res = await fetch(`${GEOCODE_URL}?${params}`);
      if (!res.ok) continue;
      const data = (await res.json()) as { results?: { lat: number; lon: number; name?: string; formatted?: string }[] };
      const first = data.results?.[0];
      if (first?.lat != null && first?.lon != null) {
        results.push({
          name: first.name || first.formatted || name.trim(),
          lat: first.lat,
          lon: first.lon,
        });
      }
    } catch {
      // skip failed geocode
    }
  }

  return NextResponse.json({ places: results });
}
