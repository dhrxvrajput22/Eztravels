import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI, SchemaType } from "@google/generative-ai";

type ActivityPreference = "adventure" | "sightseeing" | "food" | "relaxation";
type TravelGroup = "solo" | "couple" | "family";
type Budget = "low" | "moderate" | "high";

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

function buildPrompt(input: ItineraryRequest): string {
  const budgetGuide =
    input.budget === "low"
      ? "LOW budget: free/cheap attractions, hostels/budget stays, street food, local transport only."
      : input.budget === "moderate"
        ? "MODERATE budget: mix of free and paid attractions, mid-range hotels, casual and some nice meals."
        : "HIGH budget: premium experiences, better hotels, fine dining where relevant.";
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
    "Include in your JSON: destination, startingLocation, days, activityPreference, travelGroup, budget, summary (2–3 sentences on how the plan optimizes for this budget and time), estimatedTotalBudget (one short line e.g. 'USD 400–600' or '₹20,000 – ₹30,000' for the whole trip based on budget and destination), popularPlaces (array of { name, whyVisit }), suggestedHotels (array of { name, budget, note }), daysPlan (array of { day, title, morning, afternoon, evening, food }).",
  ].join("\n");
}

function buildOptimizePrompt(input: ItineraryRequest): string {
  const base = buildPrompt(input);
  return base + "\n\nIMPORTANT: This is an optimization pass. Suggest a tighter, better value itinerary for the same budget. Reduce estimatedTotalBudget where possible without sacrificing key experiences. Return the same JSON shape including estimatedTotalBudget.";
}

export async function POST(req: NextRequest) {
  try {
    if (!genAI) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is not configured." },
        { status: 500 },
      );
    }

    const body = (await req.json()) as Partial<ItineraryRequest> & { optimize?: boolean };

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

    const prompt = isOptimize ? buildOptimizePrompt(input) : buildPrompt(input);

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

