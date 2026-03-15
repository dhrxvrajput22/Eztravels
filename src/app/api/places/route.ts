import { NextRequest, NextResponse } from "next/server";

const GEOAPIFY_KEY = process.env.GEOAPIFY_API_KEY;
const GEOCODE_URL = "https://api.geoapify.com/v1/geocode/search";
const PLACES_URL = "https://api.geoapify.com/v2/places";

export type PlaceWithCoords = {
  name: string;
  lat: number;
  lon: number;
  address?: string;
  categories?: string[];
};

async function geocodeLocation(location: string): Promise<{ lat: number; lon: number } | null> {
  if (!GEOAPIFY_KEY) return null;
  const params = new URLSearchParams({
    text: location,
    format: "json",
    limit: "1",
    apiKey: GEOAPIFY_KEY,
  });
  const res = await fetch(`${GEOCODE_URL}?${params}`);
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: { lat: number; lon: number }[] };
  const first = data.results?.[0];
  if (!first?.lat || first?.lon == null) return null;
  return { lat: first.lat, lon: first.lon };
}

export async function GET(req: NextRequest) {
  if (!GEOAPIFY_KEY) {
    return NextResponse.json(
      { error: "GEOAPIFY_API_KEY is not configured." },
      { status: 500 },
    );
  }

  const location = req.nextUrl.searchParams.get("location")?.trim();
  if (!location) {
    return NextResponse.json(
      { error: "Missing 'location' query parameter." },
      { status: 400 },
    );
  }

  try {
    const coords = await geocodeLocation(location);
    if (!coords) {
      return NextResponse.json(
        { error: "Could not find coordinates for this location." },
        { status: 404 },
      );
    }

    const { lat, lon } = coords;
    const radiusMeters = 15000;
    const categories = "tourism,accommodation,catering.restaurant,entertainment";
    const params = new URLSearchParams({
      categories,
      filter: `circle:${lon},${lat},${radiusMeters}`,
      bias: `proximity:${lon},${lat}`,
      limit: "30",
      apiKey: GEOAPIFY_KEY,
    });

    const res = await fetch(`${PLACES_URL}?${params}`);
    if (!res.ok) {
      const err = await res.text();
      console.error("Geoapify Places error", res.status, err);
      return NextResponse.json(
        { error: "Places request failed." },
        { status: 502 },
      );
    }

    const data = (await res.json()) as {
      features?: {
        properties?: {
          name?: string;
          lat?: number;
          lon?: number;
          formatted?: string;
          address_line1?: string;
          address_line2?: string;
          categories?: string[];
        };
        geometry?: { coordinates?: [number, number] };
      }[];
    };

    const places: PlaceWithCoords[] = [];
    for (const f of data.features ?? []) {
      const p = f.properties;
      const lonVal = p?.lon ?? f.geometry?.coordinates?.[0];
      const latVal = p?.lat ?? f.geometry?.coordinates?.[1];
      const name = p?.name || p?.address_line1 || p?.formatted || "Unnamed place";
      if (latVal != null && lonVal != null && name) {
        places.push({
          name,
          lat: latVal,
          lon: lonVal,
          address: p?.formatted || [p?.address_line1, p?.address_line2].filter(Boolean).join(", "),
          categories: p?.categories,
        });
      }
    }

    return NextResponse.json({
      location: { lat: coords.lat, lon: coords.lon },
      places,
    });
  } catch (err) {
    console.error("Places API error", err);
    return NextResponse.json(
      { error: "Failed to fetch places." },
      { status: 500 },
    );
  }
}
