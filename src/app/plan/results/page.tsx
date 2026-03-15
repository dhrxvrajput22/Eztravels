"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { MapMarker } from "../MapView";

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

export default function PlanResultsPage() {
  const [itinerary, setItinerary] = useState<ItineraryResult | null>(null);
  const [viewMode, setViewMode] = useState<"recommendations" | "map" | "hotels">("recommendations");
  const [mapMarkers, setMapMarkers] = useState<MapMarker[]>([]);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number } | undefined>();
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
    ])
      .then(([placesRes, geoRes]) => {
        const list = placesRes.places ?? [];
        setGeoapifyPlaces(list);
        if (placesRes.location) setMapCenter({ lat: placesRes.location.lat, lon: placesRes.location.lon });
        const geoList = geoRes.places ?? [];
        setMapMarkers([
          ...list.map((p: { name: string; lat: number; lon: number }) => ({ name: p.name, lat: p.lat, lon: p.lon, type: "place" as const })),
          ...geoList.map((p: { name: string; lat: number; lon: number }) => ({ name: p.name, lat: p.lat, lon: p.lon, type: "recommended" as const })),
        ]);
      })
      .catch(() => setMapMarkers([]))
      .finally(() => setMapLoading(false));
  }, [itinerary?.destination, itinerary?.popularPlaces, itinerary?.suggestedHotels]);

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
      const res = await fetch("/api/itinerary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...params,
          optimize: true,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setOptimizeError((data?.error as string) ?? "Optimization failed.");
        return;
      }
      setItinerary(data as ItineraryResult);
      if (typeof window !== "undefined") {
        sessionStorage.setItem("eztravel_itinerary", JSON.stringify(data));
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
              <MapViewClient markers={mapMarkers} center={mapCenter} className="h-[520px]" />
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
