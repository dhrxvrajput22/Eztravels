import { NextRequest, NextResponse } from "next/server";

const UNSPLASH_KEY = process.env.UNSPLASH_ACCESS_KEY;
const UNSPLASH_SEARCH = "https://api.unsplash.com/search/photos";

export type PlacePhoto = {
  placeName: string;
  imageUrl: string;
  thumbUrl: string;
  googleSearchUrl: string;
  unsplashLink?: string;
};

export async function POST(req: NextRequest) {
  if (!UNSPLASH_KEY) {
    return NextResponse.json(
      { error: "UNSPLASH_ACCESS_KEY is not configured." },
      { status: 500 },
    );
  }

  let body: { placeNames: string[]; destination: string };
  try {
    body = (await req.json()) as { placeNames: string[]; destination: string };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const { placeNames, destination } = body;
  const places = Array.isArray(placeNames) ? placeNames.slice(0, 12) : [];
  const dest = typeof destination === "string" ? destination.trim() : "";

  const photos: PlacePhoto[] = [];

  for (const name of places) {
    const query = `${name} ${dest}`.trim() || name;
    const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    try {
      const res = await fetch(
        `${UNSPLASH_SEARCH}?query=${encodeURIComponent(query)}&per_page=1&client_id=${UNSPLASH_KEY}`,
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        results?: { urls?: { regular?: string; small?: string }; links?: { html?: string } }[];
      };
      const first = data.results?.[0];
      if (first?.urls?.regular) {
        photos.push({
          placeName: name,
          imageUrl: first.urls.regular,
          thumbUrl: first.urls.small || first.urls.regular,
          googleSearchUrl,
          unsplashLink: first.links?.html,
        });
      } else {
        photos.push({
          placeName: name,
          imageUrl: "",
          thumbUrl: "",
          googleSearchUrl,
        });
      }
    } catch {
      photos.push({
        placeName: name,
        imageUrl: "",
        thumbUrl: "",
        googleSearchUrl,
      });
    }
  }

  return NextResponse.json({ photos });
}
