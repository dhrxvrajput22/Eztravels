import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI, SchemaType } from "@google/generative-ai";

type ActivityPreference = "adventure" | "sightseeing" | "food" | "relaxation";
type TravelGroup = "solo" | "couple" | "family";
type Budget = "low" | "moderate" | "high";

type LatLon = { lat: number; lon: number };

type ItineraryRequest = {
  destination: string;
  startingLocation: string;
  days: number;
  activityPreference: ActivityPreference;
  travelGroup: TravelGroup;
  budget: Budget;
};

type DayPlan = {
  day: number;
  title: string;
  morning: string;
  afternoon: string;
  evening: string;
  food: string;
};

type PopularPlace = {
  name: string;
  whyVisit: string;
};

type SuggestedHotel = {
  name: string;
  budget: string;
  note: string;
};

type ItineraryResponse = {
  destination: string;
  startingLocation: string;
  days: number;
  activityPreference: ActivityPreference;
  travelGroup: TravelGroup;
  budget: Budget;
  summary: string;
  estimatedTotalBudget?: string;
  estimatedMinTravelDistanceCarKm?: number;
  estimatedMinTravelDistanceBikeKm?: number;
  popularPlaces: PopularPlace[];
  suggestedHotels: SuggestedHotel[];
  daysPlan: DayPlan[];
};

const genAI = (() => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenerativeAI(apiKey);
})();

// Simple in-memory cache keyed by JSON string of request body
const itineraryCache = new Map<string, ItineraryResponse>();

const MODEL_NAME = "gemini-3-flash-preview";

function haversineKm(a: LatLon, b: LatLon) {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const x =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(x));
}

type Mode = "car" | "bike";

function detourFactor(mode: Mode, straightKm: number): number {
  const base = mode === "car" ? 1.25 : 1.15;
  let distAdd = 0;
  if (straightKm <= 5) distAdd = 0.05;
  else if (straightKm <= 20) distAdd = 0.1;
  else if (straightKm <= 100) distAdd = 0.18;
  else distAdd = 0.25;
  const trafficAdd = mode === "car" ? 0.03 : 0;
  return base + distAdd + trafficAdd;
}

function estimateMinTravelDistanceKm(params: { start: LatLon; destination: LatLon }) {
  const straight = haversineKm(params.start, params.destination);
  return {
    carKm: straight * detourFactor("car", straight),
    bikeKm: straight * detourFactor("bike", straight),
  };
}

async function geocodeLocationGeoapify(location: string): Promise<LatLon | null> {
  const geoKey = process.env.GEOAPIFY_API_KEY;
  if (!geoKey) return null;
  const GEOCODE_URL = "https://api.geoapify.com/v1/geocode/search";
  const params = new URLSearchParams({
    text: location,
    format: "json",
    limit: "1",
    apiKey: geoKey,
  });
  const res = await fetch(`${GEOCODE_URL}?${params}`);
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: { lat: number; lon: number }[] };
  const first = data.results?.[0];
  if (!first?.lat || first?.lon == null) return null;
  return { lat: first.lat, lon: first.lon };
}

function parseBudgetUpperBound(value: string): number | null {
  // Extracts the highest numeric value in a range like:
  // "₹18,000 – ₹24,000", "18k-24k", "USD 400–600"
  const s = value.toLowerCase();
  const matches = Array.from(s.matchAll(/(\d[\d,.\s]*)(k)?/g));
  if (matches.length === 0) return null;
  const nums = matches
    .map((m) => {
      const raw = (m[1] ?? "").replace(/[,\s]/g, "");
      const base = Number.parseFloat(raw);
      if (!Number.isFinite(base)) return null;
      const isK = m[2] === "k";
      return isK ? base * 1000 : base;
    })
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  if (nums.length === 0) return null;
  return Math.max(...nums);
}

function buildPrompt(input: ItineraryRequest, travelDistanceKm?: { carKm?: number; bikeKm?: number }): string {
  const budgetGuide =
    input.budget === "low"
      ? "LOW budget: free/cheap attractions, hostels/budget stays, street food, local transport only."
      : input.budget === "moderate"
        ? "MODERATE budget: mix of free and paid attractions, mid-range hotels, casual and some nice meals."
        : "HIGH budget: premium experiences, better hotels, fine dining where relevant.";

  const transportHint =
    travelDistanceKm?.carKm || travelDistanceKm?.bikeKm
      ? [
          "",
          "Transportation planning hint (use this for travel time/cost assumptions):",
          `- Estimated minimum distance by car: ${travelDistanceKm.carKm ? Math.round(travelDistanceKm.carKm) : "N/A"} km`,
          `- Estimated minimum distance by bike: ${travelDistanceKm.bikeKm ? Math.round(travelDistanceKm.bikeKm) : "N/A"} km`,
          "",
        ].join("\n")
      : "";
  return [
    "You are an expert travel planner focused on OPTIMIZED BUDGET and TIME.",
    "Return ONLY valid JSON, no extra text.",
    "",
    "Requirements:",
    `- BUDGET level: ${input.budget.toUpperCase()}. ${budgetGuide} Optimize the entire itinerary (attractions, stays, food, transport) for this budget.`,
    "- Optimize for TIME: order activities geographically to minimize travel, give realistic time blocks (e.g. 9–11am, 2–4pm), avoid backtracking.",
    "- For the destination, list 5–8 POPULAR places (famous sights, must-dos) with a short 'whyVisit' for each.",
    "- Suggest 3–5 HOTELS/stays matching the budget level, with 'budget' (e.g. Budget / Mid-range / Luxury) and a short 'note' (location or vibe).",
    "",
    "Input:",
    `Destination: ${input.destination}.`,
    `Starting location: ${input.startingLocation}.`,
    `Trip length: ${input.days} days.`,
    `Activity focus: ${input.activityPreference}.`,
    `Group type: ${input.travelGroup}.`,
    `Budget: ${input.budget}.`,
    "",
    transportHint,
    "Include in your JSON: destination, startingLocation, days, activityPreference, travelGroup, budget, summary (2–3 sentences on how the plan optimizes for this budget and time), estimatedTotalBudget (one short line e.g. 'USD 400–600' or '₹20,000 – ₹30,000' for the whole trip based on budget and destination), popularPlaces (array of { name, whyVisit }), suggestedHotels (array of { name, budget, note }), daysPlan (array of { day, title, morning, afternoon, evening, food }).",
  ].join("\n");
}

function buildOptimizePrompt(
  input: ItineraryRequest,
  previousEstimatedTotalBudget?: string | null,
  travelDistanceKm?: { carKm?: number; bikeKm?: number },
): string {
  const base = buildPrompt(input, travelDistanceKm);
  const baseline =
    typeof previousEstimatedTotalBudget === "string" && previousEstimatedTotalBudget.trim()
      ? `\n\nCurrent estimatedTotalBudget baseline: ${previousEstimatedTotalBudget.trim()}\nRULE: Your new estimatedTotalBudget MUST be <= the baseline (same currency/format).`
      : "";
  return (
    base +
    baseline +
    "\n\nIMPORTANT: This is an optimization pass. Suggest a tighter, better value itinerary for the same budget. Reduce estimatedTotalBudget where possible without sacrificing key experiences. Return the same JSON shape including estimatedTotalBudget."
  );
}

export async function POST(req: NextRequest) {
  try {
    if (!genAI) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is not configured." },
        { status: 500 },
      );
    }

    const body = (await req.json()) as Partial<ItineraryRequest> & {
      optimize?: boolean;
      previousEstimatedTotalBudget?: string | null;
    };

    const budget = body.budget === "low" || body.budget === "moderate" || body.budget === "high" ? body.budget : "moderate";
    const isOptimize = body.optimize === true;
    if (
      !body.destination ||
      !body.startingLocation ||
      !body.days ||
      !body.activityPreference ||
      !body.travelGroup
    ) {
      return NextResponse.json(
        { error: "Missing required fields." },
        { status: 400 },
      );
    }

    const days = Number(body.days);
    if (!Number.isFinite(days) || days < 1 || days > 21) {
      return NextResponse.json(
        { error: "Days must be between 1 and 21." },
        { status: 400 },
      );
    }

    const input: ItineraryRequest = {
      destination: String(body.destination).trim(),
      startingLocation: String(body.startingLocation).trim(),
      days,
      activityPreference: body.activityPreference,
      travelGroup: body.travelGroup,
      budget,
    };

    const cacheKey = JSON.stringify(input);
    if (!isOptimize) {
      const cached = itineraryCache.get(cacheKey);
      if (cached) {
        return NextResponse.json(cached);
      }
    }

    const model = genAI.getGenerativeModel({
      model: MODEL_NAME,
      generationConfig: {
        temperature: isOptimize ? 0.2 : 0.3,
        topP: 0.9,
        responseMimeType: "application/json",
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            destination: { type: SchemaType.STRING },
            startingLocation: { type: SchemaType.STRING },
            days: { type: SchemaType.NUMBER },
            activityPreference: { type: SchemaType.STRING },
            travelGroup: { type: SchemaType.STRING },
            budget: { type: SchemaType.STRING },
            summary: { type: SchemaType.STRING },
            estimatedTotalBudget: { type: SchemaType.STRING },
            popularPlaces: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  name: { type: SchemaType.STRING },
                  whyVisit: { type: SchemaType.STRING },
                },
                required: ["name", "whyVisit"],
              },
            },
            suggestedHotels: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  name: { type: SchemaType.STRING },
                  budget: { type: SchemaType.STRING },
                  note: { type: SchemaType.STRING },
                },
                required: ["name", "budget", "note"],
              },
            },
            daysPlan: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  day: { type: SchemaType.NUMBER },
                  title: { type: SchemaType.STRING },
                  morning: { type: SchemaType.STRING },
                  afternoon: { type: SchemaType.STRING },
                  evening: { type: SchemaType.STRING },
                  food: { type: SchemaType.STRING },
                },
                required: ["day", "title", "morning", "afternoon", "evening", "food"],
              },
            },
          },
          required: [
            "destination",
            "startingLocation",
            "days",
            "activityPreference",
            "travelGroup",
            "budget",
            "summary",
            "estimatedTotalBudget",
            "popularPlaces",
            "suggestedHotels",
            "daysPlan",
          ],
        },
      },
    });

    // Heuristic min travel distance between starting location and destination.
    // Uses Geoapify geocoding + detour factor (no road graph available).
    let travelDistanceKm: { carKm?: number; bikeKm?: number } | undefined;
    try {
      const [startCoords, destCoords] = await Promise.all([
        geocodeLocationGeoapify(input.startingLocation),
        geocodeLocationGeoapify(input.destination),
      ]);
      if (startCoords && destCoords) {
        const est = estimateMinTravelDistanceKm({ start: startCoords, destination: destCoords });
        travelDistanceKm = { carKm: est.carKm, bikeKm: est.bikeKm };
      }
    } catch {
      // Ignore distance failures; itinerary can still be generated.
    }

    const prompt = isOptimize
      ? buildOptimizePrompt(input, body.previousEstimatedTotalBudget, travelDistanceKm)
      : buildPrompt(input, travelDistanceKm);

    const result = await model.generateContent(prompt);
    const text = result.response.text();

    let parsed: ItineraryResponse;
    try {
      const raw = JSON.parse(text) as Record<string, unknown>;
      const budgetVal = raw.budget === "low" || raw.budget === "moderate" || raw.budget === "high" ? raw.budget : input.budget;
      parsed = {
        ...raw,
        budget: budgetVal as Budget,
        estimatedTotalBudget: typeof raw.estimatedTotalBudget === "string" ? raw.estimatedTotalBudget : undefined,
        popularPlaces: Array.isArray(raw.popularPlaces) ? raw.popularPlaces : [],
        suggestedHotels: Array.isArray(raw.suggestedHotels) ? raw.suggestedHotels : [],
        daysPlan: Array.isArray(raw.daysPlan) ? raw.daysPlan : [],
      } as ItineraryResponse;
    } catch {
      return NextResponse.json(
        { error: "Failed to parse AI response.", raw: text },
        { status: 502 },
      );
    }

    if (travelDistanceKm) {
      parsed.estimatedMinTravelDistanceCarKm = travelDistanceKm.carKm;
      parsed.estimatedMinTravelDistanceBikeKm = travelDistanceKm.bikeKm;
    }

    if (isOptimize && typeof body.previousEstimatedTotalBudget === "string" && parsed.estimatedTotalBudget) {
      const prevUpper = parseBudgetUpperBound(body.previousEstimatedTotalBudget);
      const nextUpper = parseBudgetUpperBound(parsed.estimatedTotalBudget);
      if (typeof prevUpper === "number" && typeof nextUpper === "number" && nextUpper > prevUpper) {
        parsed.estimatedTotalBudget = body.previousEstimatedTotalBudget;
      }
    }

    if (!isOptimize) itineraryCache.set(cacheKey, parsed);

    return NextResponse.json(parsed);
  } catch (err: unknown) {
    console.error("Itinerary API error", err);

    const status =
      err instanceof Error &&
      "status" in err &&
      typeof (err as { status: unknown }).status === "number"
        ? ((err as { status: number }).status as number)
        : 500;

    const message =
      status === 429
        ? "Too many requests. Please wait a minute and try again."
        : "Failed to generate itinerary. Please try again later.";

    return NextResponse.json(
      { error: message },
      { status },
    );
  }
}

