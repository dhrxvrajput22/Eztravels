AI Travel Planner – Next.js + Gemini
====================================

A simple, beginner-friendly AI travel planner built with **Next.js (App Router)**, **Tailwind CSS**, and **Gemini**.  
Users enter basic trip details and get a structured, day-by-day itinerary rendered as clean UI cards.

## Tech stack

- **Frontend**: Next.js (App Router, TypeScript), Tailwind CSS
- **Backend**: Next.js API route
- **AI**: Google Gemini (`@google/generative-ai`) with structured JSON responses

## Setup

1. **Install dependencies**

```bash
npm install
```

2. **Create environment file**

Create a `.env.local` file in the project root:

```bash
GEMINI_API_KEY=your_gemini_api_key_here
```

You can get an API key from the Google AI Studio dashboard.

3. **Run the development server**

```bash
npm run dev
```

Visit `http://localhost:3000` in your browser.

## How it works

- The **travel form** on the home page collects:
  - Destination
  - Starting location
  - Number of days
  - Activity preference (Adventure, Sightseeing, Food, Relaxation)
  - Travel group (Solo, Couple, Family)
- On **“Generate itinerary”**, the client calls the API route:
  - `POST /api/itinerary` with the form data
  - The API:
    - Uses Gemini with `responseMimeType: "application/json"` and a **response schema** to force structured JSON
    - Caches responses in a simple in-memory `Map` keyed by the request payload
    - Returns an `ItineraryResponse` object with:
      - Trip summary
      - An array of `daysPlan` entries (day, title, morning, afternoon, evening, food)
- The frontend displays each day as a **card** with clear sections for morning, afternoon, evening, and food highlight.

## Features & optimizations

- **Structured JSON** from Gemini via `responseSchema`
- **Short prompt** focused on only essential trip details
- **In-memory caching** in the API route to avoid repeated calls for identical requests
- **Loading states** and disabled button while the itinerary is being generated
- **Error handling** for:
  - Missing fields
  - Invalid day ranges
  - Missing API key
  - AI/parsing failures
- **Responsive design**:
  - Stacked layout on mobile
  - Two-column layout (form + itinerary) on larger screens

## Greedy itinerary optimizer (budget + time)

There is also a classic **greedy** optimizer implementation at `src/lib/itineraryOptimizer.ts` that can select places under **budget \(B\)** and **time \(T\)**:

- **Score**: \(score = rating \cdot w_1 - cost \cdot w_2 - distance \cdot w_3\)
- **Sort** places by score (descending)
- **Pick greedily** while `totalCost ≤ B` and `totalTime ≤ T`
- **Bucket** into **Morning / Afternoon / Evening**

Example:

```ts
import { optimizeItineraryGreedy } from "@/lib/itineraryOptimizer";

const result = optimizeItineraryGreedy({
  places: [
    { name: "Museum", cost: 10, durationHours: 2, rating: 4.6, distanceFromCenterKm: 1.2 },
    { name: "Fort", cost: 0, durationHours: 1.5, rating: 4.4, distanceFromCenterKm: 3.1 },
  ],
  totalBudget: 20,
  totalTimeHours: 6,
  weights: { rating: 1.0, cost: 0.6, distance: 0.4 },
});

console.log(result.selected);
console.log(result.itinerary);
```

## Production notes

- In-memory cache resets on server restart; for production, consider Redis or a database.
- Guard your `GEMINI_API_KEY` and never expose it on the client.
- Rate limiting can be added via middleware or a proxy (e.g. edge middleware, external gateway) if needed.
