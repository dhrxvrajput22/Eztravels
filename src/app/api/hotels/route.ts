import { NextRequest, NextResponse } from "next/server";

const AMADEUS_CLIENT_ID = process.env.AMADEUS_CLIENT_ID;
const AMADEUS_CLIENT_SECRET = process.env.AMADEUS_CLIENT_SECRET;
const GEOAPIFY_KEY = process.env.GEOAPIFY_API_KEY;
const GEOCODE_URL = "https://api.geoapify.com/v1/geocode/search";
const AMADEUS_TOKEN_URL = "https://test.api.amadeus.com/v1/security/oauth2/token";
const AMADEUS_HOTELS_URL = "https://test.api.amadeus.com/v1/reference-data/locations/hotels/by-geocode";

export type HotelItem = {
  hotelId: string;
  name: string;
  address?: string;
  reviewsUrl: string;
};

type AmadeusHotel = {
  hotelId?: string;
  id?: string;
  name?: string;
  iataCode?: string;
  address?: { lines?: string[]; postalCode?: string; cityName?: string; countryCode?: string };
};

async function getAmadeusToken(): Promise<string | null> {
  if (!AMADEUS_CLIENT_ID || !AMADEUS_CLIENT_SECRET) return null;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: AMADEUS_CLIENT_ID,
    client_secret: AMADEUS_CLIENT_SECRET,
  });
  const res = await fetch(AMADEUS_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string };
  return data.access_token ?? null;
}

async function geocodeDestination(destination: string): Promise<{ lat: number; lon: number } | null> {
  if (!GEOAPIFY_KEY) return null;
  const params = new URLSearchParams({
    text: destination,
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
  const destination = req.nextUrl.searchParams.get("destination")?.trim();
  if (!destination) {
    return NextResponse.json(
      { error: "Missing 'destination' query parameter." },
      { status: 400 },
    );
  }

  if (!AMADEUS_CLIENT_ID || !AMADEUS_CLIENT_SECRET) {
    return NextResponse.json(
      { error: "Amadeus API credentials are not configured." },
      { status: 500 },
    );
  }

  try {
    const coords = await geocodeDestination(destination);
    if (!coords) {
      return NextResponse.json(
        { error: "Could not find coordinates for this destination." },
        { status: 404 },
      );
    }

    const token = await getAmadeusToken();
    if (!token) {
      return NextResponse.json(
        { error: "Failed to get Amadeus access token." },
        { status: 502 },
      );
    }

    const params = new URLSearchParams({
      latitude: String(coords.lat),
      longitude: String(coords.lon),
      radius: "5",
      radiusUnit: "KM",
    });
    const hotelsRes = await fetch(`${AMADEUS_HOTELS_URL}?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!hotelsRes.ok) {
      const err = await hotelsRes.text();
      console.error("Amadeus hotels error", hotelsRes.status, err);
      return NextResponse.json(
        { error: "Failed to fetch hotels from Amadeus." },
        { status: 502 },
      );
    }

    const raw = (await hotelsRes.json()) as { data?: AmadeusHotel[] } | AmadeusHotel[];
    const list: AmadeusHotel[] = Array.isArray(raw) ? raw : (raw as { data?: AmadeusHotel[] }).data ?? [];

    const hotels: HotelItem[] = list.slice(0, 15).map((h) => {
      const name = h.name || "Hotel";
      const address = h.address?.lines?.join(", ") || [h.address?.cityName, h.address?.postalCode, h.address?.countryCode].filter(Boolean).join(", ");
      const reviewsUrl = `https://www.google.com/search?q=${encodeURIComponent(`${name} ${destination} reviews`)}`;
      return {
        hotelId: h.hotelId || h.id || name,
        name,
        address: address || undefined,
        reviewsUrl,
      };
    });

    return NextResponse.json({ hotels, destination });
  } catch (err) {
    console.error("Hotels API error", err);
    return NextResponse.json(
      { error: "Failed to fetch hotels." },
      { status: 500 },
    );
  }
}
