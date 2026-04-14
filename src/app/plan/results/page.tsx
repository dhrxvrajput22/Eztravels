"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { MapMarker } from "../MapView";
import { optimizeItineraryGreedy, type PlaceInput } from "@/lib/itineraryOptimizer";

const MapViewClient = dynamic(() => import("../MapView"), { ssr: false });

type ActivityPreference = "adventure" | "sightseeing" | "food" | "relaxation";
type TravelGroup = "solo" | "couple" | "family";
type Budget = "low" | "moderate" | "high";

type DayPlan = {
  day: number;
  title: string;
  morning: string;
  afternoon: string;
  evening: string;
  food: string;
};

type PopularPlace = { name: string; whyVisit: string };
type SuggestedHotel = { name: string; budget: string; note: string };

type ItineraryResult = {
  destination: string;
  startingLocation: string;
  days: number;
  activityPreference: ActivityPreference;
  travelGroup: TravelGroup;
  budget?: Budget;
  summary: string;
  estimatedTotalBudget?: string;
  estimatedMinTravelDistanceCarKm?: number;
  estimatedMinTravelDistanceBikeKm?: number;
  popularPlaces?: PopularPlace[];
  suggestedHotels?: SuggestedHotel[];
  daysPlan: DayPlan[];
};

type PlanParams = {
  destination: string;
  startingLocation: string;
  days: number;
  activityPreference: ActivityPreference;
  travelGroup: TravelGroup;
  budget: Budget;
};

type AmadeusHotel = {
  hotelId: string;
  name: string;
  address?: string;
  reviewsUrl: string;
};

function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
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

function detourFactor(mode: "car" | "bike", straightKm: number): number {
  const base = mode === "car" ? 1.25 : 1.15;
  let distAdd = 0;
  if (straightKm <= 5) distAdd = 0.05;
  else if (straightKm <= 20) distAdd = 0.1;
  else if (straightKm <= 100) distAdd = 0.18;
  else distAdd = 0.25;
  const trafficAdd = mode === "car" ? 0.03 : 0;
  return base + distAdd + trafficAdd;
}

function estimateMinTravelDistanceKm(params: { start: { lat: number; lon: number }; destination: { lat: number; lon: number } }) {
  const straight = haversineKm(params.start, params.destination);
  return {
    carKm: straight * detourFactor("car", straight),
    bikeKm: straight * detourFactor("bike", straight),
  };
}

function hash01(s: string): number {
  // Deterministic 0..1 from string.
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function estimateDailyBudgetINR(level: Budget): number {
  // Simple, stable heuristics; tweak as needed.
  if (level === "low") return 2500;
  if (level === "high") return 9000;
  return 5000; // moderate
}

function parseINRRange(text: string | undefined | null): { low: number; high: number; mid: number } | null {
  if (!text) return null;
  const s = text.toLowerCase().replace(/,/g, "");

  // Handles both:
  // - "₹18,000 – ₹24,000"
  // - "₹18k – ₹24k"
  // - "18k-24k"
  const matches = Array.from(s.matchAll(/(\d+(?:\.\d+)?)(k)?/g));
  if (matches.length === 0) return null;

  const parsed = matches
    .map((m) => {
      const rawNum = m[1] ?? "";
      const k = m[2] === "k";
      const n = Number.parseFloat(rawNum);
      if (!Number.isFinite(n)) return null;
      return k ? n * 1000 : n;
    })
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n))
    .slice(0, 2);

  if (parsed.length === 0) return null;
  const low = parsed[0];
  const high = parsed.length >= 2 ? parsed[1] : parsed[0];
  const mid = (low + high) / 2;
  return { low, high, mid };
}

function formatINRRange(total: number): string {
  const lo = Math.round(total * 0.9);
  const hi = Math.round(total * 1.1);
  const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  return `${fmt(lo)} – ${fmt(hi)}`;
}

function estimateFixedCostsTripINR(level: Budget, totalTripBudgetMid: number): { lodging: number; foodAndTransport: number } {
  // Since we don't have real prices from Geoapify/Amadeus in your current setup,
  // we treat lodging + food/transport as "fixed" shares of the user's baseline trip budget.
  // The optimizer then allocates the remaining budget to activities/places.
  const lodgingShare = level === "low" ? 0.3 : level === "high" ? 0.42 : 0.36;
  const foodTransportShare = level === "low" ? 0.25 : level === "high" ? 0.2 : 0.26;
  return {
    lodging: totalTripBudgetMid * lodgingShare,
    foodAndTransport: totalTripBudgetMid * foodTransportShare,
  };
}

export default function PlanResultsPage() {
  const [itinerary, setItinerary] = useState<ItineraryResult | null>(null);
  const [viewMode, setViewMode] = useState<"recommendations" | "map" | "hotels">("recommendations");
  const [mapMarkers, setMapMarkers] = useState<MapMarker[]>([]);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number } | undefined>();
  const [routePolylines, setRoutePolylines] = useState<{ car?: { lat: number; lon: number }[]; bike?: { lat: number; lon: number }[] } | null>(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [geoapifyPlaces, setGeoapifyPlaces] = useState<{ name: string; lat: number; lon: number }[]>([]);
  const [placePhotos, setPlacePhotos] = useState<{ placeName: string; imageUrl: string; thumbUrl: string; googleSearchUrl: string }[]>([]);
  const [placePhotosLoading, setPlacePhotosLoading] = useState(false);
  const [amadeusHotels, setAmadeusHotels] = useState<AmadeusHotel[]>([]);
  const [hotelsLoading, setHotelsLoading] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);

  useEffect(() => {
    const raw = typeof window !== "undefined" ? sessionStorage.getItem("eztravel_itinerary") : null;
    if (raw) {
      try {
        setItinerary(JSON.parse(raw) as ItineraryResult);
      } catch {
        setItinerary(null);
      }
    } else {
      setItinerary(null);
    }
  }, []);

  // Ensure distance (min car/bike) is available in the UI even if the backend couldn't compute it.
  useEffect(() => {
    if (!itinerary?.startingLocation || !itinerary?.destination) return;
    if (typeof itinerary.estimatedMinTravelDistanceCarKm === "number" || typeof itinerary.estimatedMinTravelDistanceBikeKm === "number") return;

    const run = async () => {
      try {
        const res = await fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            placeNames: [itinerary.startingLocation, itinerary.destination],
            biasLocation: itinerary.destination,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { places?: { name: string; lat: number; lon: number }[] };
        const places = Array.isArray(data.places) ? data.places : [];

        const start = places.find((p) => p.name === itinerary.startingLocation) ?? places[0];
        const dest = places.find((p) => p.name === itinerary.destination) ?? places[1] ?? places[0];
        if (!start || !dest) return;

        const est = estimateMinTravelDistanceKm({ start: { lat: start.lat, lon: start.lon }, destination: { lat: dest.lat, lon: dest.lon } });
        setItinerary((prev) =>
          prev
            ? {
                ...prev,
                estimatedMinTravelDistanceCarKm: est.carKm,
                estimatedMinTravelDistanceBikeKm: est.bikeKm,
              }
            : prev,
        );
      } catch {
        // ignore
      }
    };

    run();
  }, [itinerary?.startingLocation, itinerary?.destination, itinerary?.estimatedMinTravelDistanceCarKm, itinerary?.estimatedMinTravelDistanceBikeKm]);

  useEffect(() => {
    if (!itinerary?.destination) return;
    const dest = itinerary.destination;
    setMapLoading(true);
    Promise.all([
      fetch(`/api/places?location=${encodeURIComponent(dest)}`).then((r) =>
        r.ok ? r.json() : { places: [], location: null },
      ),
      fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placeNames: [
            ...(itinerary.popularPlaces?.map((p) => p.name) ?? []),
            ...(itinerary.suggestedHotels?.map((h) => h.name) ?? []),
          ],
          biasLocation: dest,
        }),
      }).then((r) => (r.ok ? r.json() : { places: [] })),
      fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placeNames: [itinerary.startingLocation, itinerary.destination],
          biasLocation: dest,
        }),
      }).then((r) => (r.ok ? r.json() : { places: [] })),
    ])
      .then(([placesRes, geoRes, routeRes]) => {
        const list = placesRes.places ?? [];
        setGeoapifyPlaces(list);
        if (placesRes.location) setMapCenter({ lat: placesRes.location.lat, lon: placesRes.location.lon });
        const geoList = geoRes.places ?? [];
        const routePlaces = routeRes.places ?? [];
        const destCenter =
          placesRes.location && typeof placesRes.location.lat === "number" && typeof placesRes.location.lon === "number"
            ? { lat: placesRes.location.lat, lon: placesRes.location.lon }
            : null;

        // Because the `/api/geocode` endpoint only returns successful geocodes,
        // the order in `routePlaces` may shift if one of the two locations fails.
        // We pick destination as the point closest to the Geoapify destination center.
        let startRoute: { lat: number; lon: number } | null = null;
        let destRoute: { lat: number; lon: number } | null = null;
        if (destCenter && routePlaces.length > 0) {
          const sortedByDistance = routePlaces
            .map((p) => ({ p, d: haversineKm({ lat: p.lat, lon: p.lon }, destCenter) }))
            .sort((a, b) => a.d - b.d);

          destRoute = sortedByDistance[0]?.p ?? null;
          startRoute = sortedByDistance.length > 1 ? sortedByDistance[sortedByDistance.length - 1]?.p ?? null : null;

          // If only one geocode succeeded and it's not basically the destination center, treat it as "start".
          if (!startRoute && routePlaces.length === 1) {
            if (sortedByDistance[0]?.d != null && sortedByDistance[0].d > 1) {
              startRoute = sortedByDistance[0].p;
              destRoute = destCenter;
            }
          }
        } else {
          // Fallback: use indices if we can't compute destination center.
          startRoute = routePlaces.length > 0 ? routePlaces[0] : null;
          destRoute = routePlaces.length > 1 ? routePlaces[1] : placesRes.location ?? null;
        }

        const routeMarkers: MapMarker[] = startRoute && destRoute
          ? [
              { name: itinerary.startingLocation, lat: startRoute.lat, lon: startRoute.lon, type: "start" },
              { name: itinerary.destination, lat: destRoute.lat, lon: destRoute.lon, type: "destination" },
            ]
          : [];

        setMapMarkers([
          ...routeMarkers,
          ...list.map((p: { name: string; lat: number; lon: number }) => ({ name: p.name, lat: p.lat, lon: p.lon, type: "place" as const })),
          ...geoList.map((p: { name: string; lat: number; lon: number }) => ({ name: p.name, lat: p.lat, lon: p.lon, type: "recommended" as const })),
        ]);

        // Road route polyline + road distance (min route) using OSRM.
        // If it fails, MapView falls back to straight line.
        if (startRoute && destRoute) {
          (async () => {
            try {
              const r = await fetch("/api/route-between", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  start: { lat: startRoute.lat, lon: startRoute.lon },
                  destination: { lat: destRoute.lat, lon: destRoute.lon },
                }),
              });
              if (!r.ok) return;
              const data = (await r.json()) as {
                car?: { distanceKm: number; polyline: { lat: number; lon: number }[] } | null;
                bike?: { distanceKm: number; polyline: { lat: number; lon: number }[] } | null;
              };

              const carPolyline = data.car?.polyline ?? undefined;
              const bikePolyline = data.bike?.polyline ?? undefined;
              setRoutePolylines({ car: carPolyline, bike: bikePolyline });

              const carKm = data.car?.distanceKm;
              const bikeKm = data.bike?.distanceKm;

              if (typeof carKm === "number" || typeof bikeKm === "number") {
                setItinerary((prev) =>
                  prev
                    ? {
                        ...prev,
                        estimatedMinTravelDistanceCarKm: typeof carKm === "number" ? carKm : prev.estimatedMinTravelDistanceCarKm,
                        estimatedMinTravelDistanceBikeKm: typeof bikeKm === "number" ? bikeKm : prev.estimatedMinTravelDistanceBikeKm,
                      }
                    : prev,
                );
              }
            } catch {
              // ignore
            }
          })();
        }
      })
      .catch(() => setMapMarkers([]))
      .finally(() => setMapLoading(false));
  }, [itinerary?.destination, itinerary?.startingLocation, itinerary?.popularPlaces, itinerary?.suggestedHotels]);

  useEffect(() => {
    if (!itinerary?.destination || !itinerary.popularPlaces?.length) return;
    setPlacePhotosLoading(true);
    fetch("/api/place-photos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        placeNames: itinerary.popularPlaces.map((p) => p.name),
        destination: itinerary.destination,
      }),
    })
      .then((r) => (r.ok ? r.json() : { photos: [] }))
      .then((d: { photos?: { placeName: string; imageUrl: string; thumbUrl: string; googleSearchUrl: string }[] }) => setPlacePhotos(d.photos ?? []))
      .catch(() => setPlacePhotos([]))
      .finally(() => setPlacePhotosLoading(false));
  }, [itinerary?.destination, itinerary?.popularPlaces]);

  const handleOptimize = async () => {
    const raw = typeof window !== "undefined" ? sessionStorage.getItem("eztravel_plan_params") : null;
    if (!raw || !itinerary) return;
    let params: PlanParams;
    try {
      params = JSON.parse(raw) as PlanParams;
    } catch {
      return;
    }
    if (!params.destination || !params.startingLocation || !params.days || !params.activityPreference || !params.travelGroup || !params.budget) {
      return;
    }
    setOptimizeError(null);
    setOptimizing(true);
    try {
      // Always compute (min) distance between startingLocation and destination for the header.
      // This is independent from the place-cost optimizer.
      try {
        const geoRes = await fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            placeNames: [params.startingLocation, itinerary.destination],
            biasLocation: itinerary.destination,
          }),
        });
        if (geoRes.ok) {
          const geoData = (await geoRes.json()) as { places?: { name: string; lat: number; lon: number }[] };
          const places = Array.isArray(geoData.places) ? geoData.places : [];
          const start = places.find((p) => p.name === params.startingLocation) ?? places[0];
          const dest = places.find((p) => p.name === itinerary.destination) ?? places[1] ?? places[0];
          if (start && dest) {
            const est = estimateMinTravelDistanceKm({
              start: { lat: start.lat, lon: start.lon },
              destination: { lat: dest.lat, lon: dest.lon },
            });
            // Store it immediately so UI shows it even if optimization fails later.
            setItinerary((prev) =>
              prev
                ? {
                    ...prev,
                    estimatedMinTravelDistanceCarKm: est.carKm,
                    estimatedMinTravelDistanceBikeKm: est.bikeKm,
                  }
                : prev,
            );
          }
        }
      } catch {
        // ignore
      }

      // Use the greedy optimizer on real fetched places (Geoapify) so the itinerary actually changes.
      let center = mapCenter;
      let placesForOptimize = geoapifyPlaces;
      if (!center || placesForOptimize.length === 0) {
        const dest = itinerary.destination;
        const placesRes = await fetch(`/api/places?location=${encodeURIComponent(dest)}`).then((r) =>
          r.ok ? r.json() : { places: [], location: null },
        );
        if (placesRes?.location?.lat != null && placesRes?.location?.lon != null) {
          center = { lat: placesRes.location.lat, lon: placesRes.location.lon };
          setMapCenter(center);
        }
        placesForOptimize = Array.isArray(placesRes?.places) ? placesRes.places : [];
        if (placesForOptimize.length > 0) setGeoapifyPlaces(placesForOptimize);
      }

      if (!center || placesForOptimize.length === 0) {
        setOptimizeError("Could not load places for optimization. Please check GEOAPIFY_API_KEY and try again.");
        return;
      }

      // Baseline budget comes from your existing Gemini estimate.
      // We then allocate:
      // - lodging + food/transport (fixed shares)
      // - remaining budget goes to places (optimized by greedy algorithm)
      const parsedBaseline = parseINRRange(itinerary.estimatedTotalBudget);
      const baselineMid = parsedBaseline?.mid ?? estimateDailyBudgetINR(params.budget) * params.days;
      const { lodging, foodAndTransport } = estimateFixedCostsTripINR(params.budget, baselineMid);
      const fixedTotal = lodging + foodAndTransport;
      const remainingForPlacesTotal = Math.max(0, baselineMid - fixedTotal);
      const dailyBudget = remainingForPlacesTotal / Math.max(1, params.days);
      const dailyTimeHours = 8; // total available time per day (T)

      // Build PlaceInput list with deterministic heuristics for cost/duration/rating.
      const basePlaces: PlaceInput[] = placesForOptimize.map((p) => {
        const dKm = haversineKm(center, { lat: p.lat, lon: p.lon });
        const r = 3.8 + hash01(p.name + "|r") * 1.2; // 3.8..5.0
        const durationHours = 1.0 + hash01(p.name + "|t") * 2.0; // 1..3

        // Scale activity/entry costs to the remaining budget.
        // This makes the displayed total budget include lodging + food/transport (fixed),
        // and places (chosen by the optimizer).
        const minCost = Math.max(0, dailyBudget * 0.05);
        const maxCost = Math.max(minCost + 1, dailyBudget * 0.25);
        const cost = Math.round(minCost + hash01(p.name + "|c") * (maxCost - minCost));

        return {
          name: p.name,
          cost,
          durationHours,
          rating: Number(r.toFixed(1)),
          distanceFromCenterKm: Number(dKm.toFixed(2)),
        };
      });

      let remaining = [...basePlaces];
      const newDaysPlan: DayPlan[] = [];
      let totalCost = 0;

      for (let day = 1; day <= params.days; day++) {
        const res = optimizeItineraryGreedy({
          places: remaining,
          totalBudget: dailyBudget,
          totalTimeHours: dailyTimeHours,
          weights: { rating: 1.0, cost: 0.6, distance: 0.4 },
          normalizeCostAndDistance: true,
          dayPartCaps: { Morning: 0.4, Afternoon: 0.4, Evening: 0.2 },
        });

        totalCost += res.totals.cost;
        const pickedNames = new Set(res.selected.map((x) => x.name));
        remaining = remaining.filter((p) => !pickedNames.has(p.name));

        const joinNames = (list: PlaceInput[]) => (list.length ? list.map((x) => x.name).join(", ") : "Free time / local explore");

        newDaysPlan.push({
          day,
          title: `Optimized day ${day}`,
          morning: joinNames(res.itinerary.Morning),
          afternoon: joinNames(res.itinerary.Afternoon),
          evening: joinNames(res.itinerary.Evening),
          food: params.budget === "low" ? "Street food + local cafes" : params.budget === "high" ? "Popular restaurants + 1 fine-dining meal" : "Mix of cafes and local restaurants",
        });
      }

      const updated: ItineraryResult = {
        ...itinerary,
        summary:
          "Optimized using a greedy score-based algorithm under daily budget/time constraints (rating vs cost vs distance).",
        // Include fixed lodging + food/transport so the total budget reflects "rent cost" too.
        estimatedTotalBudget: formatINRRange(fixedTotal + totalCost),
        daysPlan: newDaysPlan,
      };

      setItinerary(updated);
      if (typeof window !== "undefined") {
        sessionStorage.setItem("eztravel_itinerary", JSON.stringify(updated));
      }
    } catch {
      setOptimizeError("Something went wrong. Please try again.");
    } finally {
      setOptimizing(false);
    }
  };

  useEffect(() => {
    if (!itinerary?.destination || viewMode !== "hotels") return;
    setHotelsLoading(true);
    fetch(`/api/hotels?destination=${encodeURIComponent(itinerary.destination)}`)
      .then((r) => (r.ok ? r.json() : { hotels: [] }))
      .then((d: { hotels?: AmadeusHotel[] }) => setAmadeusHotels(d.hotels ?? []))
      .catch(() => setAmadeusHotels([]))
      .finally(() => setHotelsLoading(false));
  }, [itinerary?.destination, viewMode]);

  if (!itinerary) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center gap-6 px-6">
        <p className="text-slate-300 text-center">No itinerary found. Generate one first.</p>
        <Link
          href="/plan"
          className="rounded-full bg-amber-500 px-6 py-3 text-slate-900 font-semibold hover:bg-amber-400"
        >
          Plan your trip
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-50">
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 lg:px-10">
        <header className="mb-8">
          <Link href="/plan" className="text-base text-slate-400 hover:text-slate-200">
            ← Back to plan
          </Link>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{itinerary.destination}</h1>
          <p className="mt-1 text-slate-400">
            From {itinerary.startingLocation} · {itinerary.days} days ·{" "}
            {itinerary.activityPreference.charAt(0).toUpperCase() + itinerary.activityPreference.slice(1)} ·{" "}
            {itinerary.travelGroup.charAt(0).toUpperCase() + itinerary.travelGroup.slice(1)}
            {itinerary.budget && ` · ${itinerary.budget.charAt(0).toUpperCase() + itinerary.budget.slice(1)} budget`}
          </p>
          {(typeof itinerary.estimatedMinTravelDistanceCarKm === "number" || typeof itinerary.estimatedMinTravelDistanceBikeKm === "number") && (
            <p className="mt-2 text-xs text-slate-500">
              Estimated travel: Car{" "}
              {typeof itinerary.estimatedMinTravelDistanceCarKm === "number" ? Math.round(itinerary.estimatedMinTravelDistanceCarKm) : "N/A"} km · Bike{" "}
              {typeof itinerary.estimatedMinTravelDistanceBikeKm === "number" ? Math.round(itinerary.estimatedMinTravelDistanceBikeKm) : "N/A"} km
            </p>
          )}
        </header>

        <div className="mb-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setViewMode("recommendations")}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              viewMode === "recommendations" ? "bg-amber-500 text-slate-900" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            Recommendations
          </button>
          <button
            type="button"
            onClick={() => setViewMode("map")}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              viewMode === "map" ? "bg-amber-500 text-slate-900" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            Map
          </button>
          <button
            type="button"
            onClick={() => setViewMode("hotels")}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              viewMode === "hotels" ? "bg-amber-500 text-slate-900" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            Hotels
          </button>
        </div>

        {viewMode === "map" && (
          <div className="min-h-[520px] rounded-2xl border border-slate-800 overflow-hidden">
            {mapLoading ? (
              <div className="flex h-[520px] items-center justify-center text-slate-400">Loading map…</div>
            ) : (
              <MapViewClient markers={mapMarkers} center={mapCenter} className="h-[520px]" routePolylines={routePolylines ?? undefined} />
            )}
          </div>
        )}

        {viewMode === "hotels" && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-lg font-semibold text-slate-50">Hotels near {itinerary.destination}</h2>
            <p className="mt-1 text-sm text-slate-500">Click a hotel to see reviews on Google.</p>
            {hotelsLoading ? (
              <div className="mt-6 flex items-center justify-center gap-2 text-slate-400">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-600 border-t-amber-400" />
                Loading hotels…
              </div>
            ) : amadeusHotels.length === 0 ? (
              <p className="mt-6 text-slate-500">No hotels found. Check Amadeus API credentials.</p>
            ) : (
              <ul className="mt-6 space-y-3">
                {amadeusHotels.map((hotel) => (
                  <li key={hotel.hotelId}>
                    <a
                      href={hotel.reviewsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-xl border border-slate-700 bg-slate-800/60 p-4 transition hover:border-amber-500/50 hover:bg-slate-800"
                    >
                      <span className="font-medium text-slate-100">{hotel.name}</span>
                      {hotel.address && <p className="mt-1 text-sm text-slate-400">{hotel.address}</p>}
                      <span className="mt-2 inline-block text-xs text-amber-400">View reviews →</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {viewMode === "recommendations" && (
          <div className="space-y-6">
            <p className="text-slate-200">{itinerary.summary}</p>

            <div className="flex flex-wrap items-center gap-3">
              {itinerary.estimatedTotalBudget && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
                  <span className="text-xs font-semibold uppercase tracking-wide text-amber-400/90">Total budget</span>
                  <p className="mt-1 text-lg font-semibold text-amber-200">{itinerary.estimatedTotalBudget}</p>
                </div>
              )}
              <button
                  type="button"
                  onClick={handleOptimize}
                  disabled={optimizing}
                  className="inline-flex items-center gap-2 rounded-full bg-slate-700 px-4 py-2.5 text-sm font-medium text-slate-100 transition hover:bg-slate-600 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {optimizing ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-500 border-t-amber-400" />
                      Optimizing…
                    </>
                  ) : (
                    "Optimize for budget"
                  )}
                </button>
              {optimizeError && (
                <p className="w-full text-sm text-amber-400/90">{optimizeError}</p>
              )}
            </div>

            {(placePhotosLoading || placePhotos.length > 0) && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
                <h3 className="text-base font-semibold uppercase tracking-wide text-slate-400">Places photos</h3>
                <p className="mt-1 text-xs text-slate-500">Click a place to open Google search.</p>
                {placePhotosLoading ? (
                  <div className="mt-4 flex justify-center text-slate-400">Loading photos…</div>
                ) : (
                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                    {placePhotos.map((photo, i) => (
                      <a
                        key={`${photo.placeName}-${i}`}
                        href={photo.googleSearchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-800/60 transition hover:border-amber-500/50"
                      >
                        <div className="aspect-[4/3] w-full bg-slate-700">
                          {photo.imageUrl ? (
                            <img src={photo.thumbUrl || photo.imageUrl} alt={photo.placeName} className="h-full w-full object-cover group-hover:scale-105" />
                          ) : (
                            <div className="flex h-full items-center justify-center text-slate-500">No image</div>
                          )}
                        </div>
                        <div className="p-3">
                          <span className="text-sm font-medium text-slate-100">{photo.placeName}</span>
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {itinerary.popularPlaces && itinerary.popularPlaces.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
                <h3 className="text-base font-semibold uppercase tracking-wide text-slate-400">Popular places</h3>
                <ul className="mt-3 space-y-2">
                  {itinerary.popularPlaces.map((place, i) => (
                    <li key={i} className="flex flex-col gap-0.5 text-sm text-slate-200">
                      <span className="font-medium text-slate-100">{place.name}</span>
                      <span className="text-xs text-slate-400">{place.whyVisit}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {itinerary.suggestedHotels && itinerary.suggestedHotels.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
                <h3 className="text-base font-semibold uppercase tracking-wide text-slate-400">Suggested stays</h3>
                <ul className="mt-3 space-y-2">
                  {itinerary.suggestedHotels.map((hotel, i) => (
                    <li key={i} className="flex flex-col gap-0.5 text-sm text-slate-200">
                      <span className="font-medium text-slate-100">{hotel.name}</span>
                      <span className="text-xs text-slate-400">{hotel.budget}{hotel.note ? ` · ${hotel.note}` : ""}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {geoapifyPlaces.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Places in {itinerary.destination}</h3>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {geoapifyPlaces.slice(0, 15).map((place, i) => (
                    <li key={i} className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-1.5 text-xs text-slate-200">{place.name}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {itinerary.daysPlan.map((day) => (
                <article key={day.day} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-sm text-slate-100 shadow-sm">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Day {day.day}</h3>
                  <p className="text-sm font-medium text-slate-50">{day.title}</p>
                  <dl className="mt-2 space-y-2 text-xs text-slate-200">
                    <div><dt className="font-semibold text-slate-300">Morning</dt><dd>{day.morning}</dd></div>
                    <div><dt className="font-semibold text-slate-300">Afternoon</dt><dd>{day.afternoon}</dd></div>
                    <div><dt className="font-semibold text-slate-300">Evening</dt><dd>{day.evening}</dd></div>
                    <div><dt className="font-semibold text-slate-300">Food</dt><dd>{day.food}</dd></div>
                  </dl>
                </article>
              ))}
            </div>
          </div>
        )}

        <footer className="mt-10 border-t border-slate-800 pt-4 text-center text-xs text-slate-500">
          Eztravel · Next.js & Gemini
        </footer>
      </div>
    </div>
  );
}
