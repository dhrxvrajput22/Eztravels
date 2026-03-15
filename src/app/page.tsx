"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const RECOMMENDED_PLACES = [
  { name: "Paris, France", tag: "Monuments & culture" },
  { name: "London, UK", tag: "History & museums" },
  { name: "Agra, India", tag: "Taj Mahal & monuments" },
  { name: "Rome, Italy", tag: "Ancient ruins" },
  { name: "Dubai, UAE", tag: "Modern & desert" },
  { name: "Kyoto, Japan", tag: "Temples & gardens" },
];

export default function Home() {
  const [placePhotos, setPlacePhotos] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch("/api/place-photos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        placeNames: RECOMMENDED_PLACES.map((p) => p.name),
        destination: "",
      }),
    })
      .then((r) => (r.ok ? r.json() : { photos: [] }))
      .then((data: { photos?: { placeName: string; imageUrl: string; thumbUrl: string }[] }) => {
        const map: Record<string, string> = {};
        for (const photo of data.photos ?? []) {
          if (photo.placeName && (photo.thumbUrl || photo.imageUrl)) {
            map[photo.placeName] = photo.thumbUrl || photo.imageUrl;
          }
        }
        setPlacePhotos(map);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950">
      {/* Navbar */}
      <nav className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-8">
        <Link href="/" className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
          <span className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            Eztravel
          </span>
          <span className="text-xs text-slate-400 sm:text-sm">
            the optimized budget planner
          </span>
        </Link>
        <Link
          href="/plan"
          className="rounded-full bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-900 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 hover:shadow-amber-500/30 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:ring-offset-2 focus:ring-offset-slate-950"
        >
          Get started
        </Link>
      </nav>

      {/* Background gradient + noise */}
      <div
        className="absolute inset-0 bg-gradient-to-br from-slate-950 via-indigo-950/30 to-slate-950 animate-gradient"
        aria-hidden
      />
      <div
        className="absolute inset-0 opacity-[0.02]"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23ffffff' fill-opacity='1'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
        }}
        aria-hidden
      />

      {/* Floating shapes */}
      <div
        className="absolute left-[12%] top-[22%] text-4xl opacity-20 animate-float select-none sm:text-5xl"
        aria-hidden
      >
        ✈️
      </div>
      <div
        className="absolute right-[15%] top-[35%] text-3xl opacity-15 animate-float-delay select-none sm:text-4xl"
        aria-hidden
      >
        🗺️
      </div>
      <div
        className="absolute bottom-[28%] left-[18%] text-2xl opacity-10 animate-float select-none sm:text-3xl"
        style={{ animationDelay: "2s" }}
        aria-hidden
      >
        🌅
      </div>
      <div
        className="absolute bottom-[35%] right-[20%] text-3xl opacity-15 animate-float-delay select-none sm:text-4xl"
        style={{ animationDelay: "0.5s" }}
        aria-hidden
      >
        📍
      </div>

      <div className="relative flex min-h-screen flex-col items-center justify-center px-6 py-16 text-center">
        <h1
          className="max-w-4xl text-4xl font-bold tracking-tight text-white sm:text-5xl md:text-6xl lg:text-7xl animate-fade-up"
          style={{ animationDelay: "0.1s", animationFillMode: "both" }}
        >
          Plan your next{" "}
          <span className="bg-gradient-to-r from-amber-300 via-orange-200 to-amber-300 bg-clip-text text-transparent">
            adventure
          </span>
        </h1>
        <p
          className="mt-6 max-w-xl text-lg text-slate-400 sm:text-xl animate-fade-up"
          style={{ animationDelay: "0.3s", animationFillMode: "both" }}
        >
          Get a personalized, day-by-day itinerary in seconds—powered by AI.
        </p>
        <div
          className="mt-10 animate-scale-in"
          style={{ animationDelay: "0.5s", animationFillMode: "both" }}
        >
          <Link
            href="/plan"
            className="group inline-flex items-center gap-2 rounded-full bg-amber-500 px-8 py-4 text-base font-semibold text-slate-900 shadow-lg shadow-amber-500/25 transition hover:bg-amber-400 hover:shadow-amber-500/40 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:ring-offset-2 focus:ring-offset-slate-950"
          >
            Create your travel plan
            <span className="transition group-hover:translate-x-0.5" aria-hidden>
              →
            </span>
          </Link>
        </div>
        <p
          className="mt-8 text-sm text-slate-500 animate-fade-up"
          style={{ animationDelay: "0.7s", animationFillMode: "both" }}
        >
          Destination, days, preferences—we handle the rest.
        </p>

        <div
          className="mt-14 w-full max-w-4xl animate-fade-up px-4"
          style={{ animationDelay: "0.9s", animationFillMode: "both" }}
        >
          <p className="mb-5 text-base font-medium text-slate-400">
            Recommended places to visit
          </p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {RECOMMENDED_PLACES.map((place) => (
              <Link
                key={place.name}
                href={`/plan?destination=${encodeURIComponent(place.name)}`}
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900/50 transition hover:border-amber-500/50 hover:bg-slate-800/60 hover:shadow-lg hover:shadow-amber-500/10"
              >
                <div className="aspect-[4/3] w-full bg-slate-800">
                  {placePhotos[place.name] ? (
                    <img
                      src={placePhotos[place.name]}
                      alt={place.name}
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-slate-600">
                      <span className="text-3xl opacity-50">✈️</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-col p-4 text-left">
                  <span className="font-medium text-slate-100 group-hover:text-amber-200">
                    {place.name}
                  </span>
                  <span className="mt-0.5 text-xs text-slate-500">{place.tag}</span>
                </div>
              </Link>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Click a destination to open the planner with it pre-filled.
          </p>
        </div>
      </div>

      <footer className="absolute bottom-4 left-0 right-0 text-center text-xs text-slate-600">
        Eztravel · Next.js & Gemini
      </footer>
    </div>
  );
}
