import { NextResponse } from "next/server";

const UNSPLASH_KEY = process.env.UNSPLASH_ACCESS_KEY;
const UNSPLASH_SEARCH = "https://api.unsplash.com/search/photos";

const TRAVEL_QUERIES = ["travel destination", "travel landscape", "road trip", "travel adventure", "travel mountains", "travel beach"];

export async function GET() {
  if (!UNSPLASH_KEY) {
    return NextResponse.json(
      { error: "UNSPLASH_ACCESS_KEY is not configured." },
      { status: 500 },
    );
  }

  const query = TRAVEL_QUERIES[Math.floor(Math.random() * TRAVEL_QUERIES.length)];
  const page = Math.floor(Math.random() * 5) + 1;

  try {
    const res = await fetch(
      `${UNSPLASH_SEARCH}?query=${encodeURIComponent(query)}&per_page=1&page=${page}&orientation=landscape&client_id=${UNSPLASH_KEY}`,
    );
    if (!res.ok) {
      return NextResponse.json({ url: null });
    }
    const data = (await res.json()) as {
      results?: { urls?: { regular?: string } }[];
    };
    const url = data.results?.[0]?.urls?.regular ?? null;
    return NextResponse.json({ url });
  } catch {
    return NextResponse.json({ url: null });
  }
}
