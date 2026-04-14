"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";

type ActivityPreference = "adventure" | "sightseeing" | "food" | "relaxation";
type TravelGroup = "solo" | "couple" | "family";

type Budget = "low" | "moderate" | "high";

type ItineraryFormState = {
  destination: string;
  startingLocation: string;
  days: string;
  activityPreference: ActivityPreference | "";
  travelGroup: TravelGroup | "";
  budget: Budget | "";
};

export default function PlanPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [form, setForm] = useState<ItineraryFormState>({
    destination: "",
    startingLocation: "",
    days: "",
    activityPreference: "",
    travelGroup: "",
    budget: "",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [destinationSuggestions, setDestinationSuggestions] = useState<{ label: string }[]>([]);
  const [destinationSuggestionsOpen, setDestinationSuggestionsOpen] = useState(false);
  const [destinationSuggestionsLoading, setDestinationSuggestionsLoading] = useState(false);
  const destinationDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const destinationQueryRef = useRef<string>("");
  const suppressNextDestinationFetchRef = useRef<boolean>(false);
  const destinationWrapperRef = useRef<HTMLDivElement>(null);
  const [startingSuggestions, setStartingSuggestions] = useState<{ label: string }[]>([]);
  const [startingSuggestionsOpen, setStartingSuggestionsOpen] = useState(false);
  const [startingSuggestionsLoading, setStartingSuggestionsLoading] = useState(false);
  const startingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startingQueryRef = useRef<string>("");
  const suppressNextStartingFetchRef = useRef<boolean>(false);
  const startingWrapperRef = useRef<HTMLDivElement>(null);
  const [travelHeroUrl, setTravelHeroUrl] = useState<string | null>(null);
  const [travelHeroLoaded, setTravelHeroLoaded] = useState(false);

  const normalizeLabel = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

  const filteredDestinationSuggestions = destinationSuggestions.filter((s) => {
    return normalizeLabel(s.label) !== normalizeLabel(form.destination);
  });

  const filteredStartingSuggestions = startingSuggestions.filter((s) => {
    return normalizeLabel(s.label) !== normalizeLabel(form.startingLocation);
  });

  const destinationSuggestionsToShow =
    filteredDestinationSuggestions.length > 0 ? filteredDestinationSuggestions : destinationSuggestions;

  const startingSuggestionsToShow =
    filteredStartingSuggestions.length > 0 ? filteredStartingSuggestions : startingSuggestions;

  const fetchDestinationSuggestions = useCallback((q: string) => {
    if (q.length < 2) {
      setDestinationSuggestions([]);
      setDestinationSuggestionsOpen(false);
      return;
    }
    setDestinationSuggestionsOpen(true);
    setDestinationSuggestionsLoading(true);
    fetch(`/api/autocomplete?q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((data: { suggestions?: { label: string }[] }) => {
        if (destinationQueryRef.current !== q) return; // ignore stale responses
        setDestinationSuggestions(data.suggestions ?? []);
        setDestinationSuggestionsOpen((data.suggestions?.length ?? 0) > 0);
      })
      .catch(() => {
        if (destinationQueryRef.current !== q) return; // ignore stale errors
        setDestinationSuggestions([]);
        setDestinationSuggestionsOpen(false);
      })
      .finally(() => setDestinationSuggestionsLoading(false));
  }, []);

  const fetchStartingSuggestions = useCallback((q: string) => {
    if (q.length < 2) {
      setStartingSuggestions([]);
      setStartingSuggestionsOpen(false);
      return;
    }
    setStartingSuggestionsOpen(true);
    setStartingSuggestionsLoading(true);
    fetch(`/api/autocomplete?q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((data: { suggestions?: { label: string }[] }) => {
        if (startingQueryRef.current !== q) return; // ignore stale responses
        setStartingSuggestions(data.suggestions ?? []);
        setStartingSuggestionsOpen((data.suggestions?.length ?? 0) > 0);
      })
      .catch(() => {
        if (startingQueryRef.current !== q) return; // ignore stale errors
        setStartingSuggestions([]);
        setStartingSuggestionsOpen(false);
      })
      .finally(() => setStartingSuggestionsLoading(false));
  }, []);

  useEffect(() => {
    const q = form.destination.trim();
    if (suppressNextDestinationFetchRef.current) {
      suppressNextDestinationFetchRef.current = false;
      return;
    }
    destinationQueryRef.current = q;
    if (destinationDebounceRef.current) clearTimeout(destinationDebounceRef.current);
    if (q.length < 2) {
      setDestinationSuggestions([]);
      setDestinationSuggestionsOpen(false);
      return;
    }
    destinationDebounceRef.current = setTimeout(() => fetchDestinationSuggestions(q), 280);
    return () => {
      if (destinationDebounceRef.current) clearTimeout(destinationDebounceRef.current);
    };
  }, [form.destination, fetchDestinationSuggestions]);

  useEffect(() => {
    const q = form.startingLocation.trim();
    if (suppressNextStartingFetchRef.current) {
      suppressNextStartingFetchRef.current = false;
      return;
    }
    startingQueryRef.current = q;
    if (startingDebounceRef.current) clearTimeout(startingDebounceRef.current);
    if (q.length < 2) {
      setStartingSuggestions([]);
      setStartingSuggestionsOpen(false);
      return;
    }
    startingDebounceRef.current = setTimeout(() => fetchStartingSuggestions(q), 280);
    return () => {
      if (startingDebounceRef.current) clearTimeout(startingDebounceRef.current);
    };
  }, [form.startingLocation, fetchStartingSuggestions]);

  useEffect(() => {
    const dest = searchParams.get("destination");
    if (dest && typeof dest === "string") {
      setForm((prev) => ({ ...prev, destination: decodeURIComponent(dest.trim()) }));
    }
  }, [searchParams]);

  useEffect(() => {
    setTravelHeroLoaded(false);
    fetch("/api/travel-hero")
      .then((r) => (r.ok ? r.json() : { url: null }))
      .then((d: { url?: string | null }) => {
        setTravelHeroUrl(d.url ?? null);
        setTravelHeroLoaded(true);
      })
      .catch(() => {
        setTravelHeroUrl(null);
        setTravelHeroLoaded(true);
      });
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (destinationWrapperRef.current && !destinationWrapperRef.current.contains(target)) {
        setDestinationSuggestionsOpen(false);
      }
      if (startingWrapperRef.current && !startingWrapperRef.current.contains(target)) {
        setStartingSuggestionsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const daysNum = Number(form.days);
    if (!form.days.trim() || !Number.isFinite(daysNum) || daysNum < 1 || daysNum > 21) {
      setError("Please enter number of days (1–21).");
      return;
    }
    if (!form.travelGroup) {
      setError("Please select travel group.");
      return;
    }
    if (!form.activityPreference) {
      setError("Please select an activity preference.");
      return;
    }
    if (!form.budget) {
      setError("Please select a budget.");
      return;
    }
    setLoading(true);

    try {
      const res = await fetch("/api/itinerary", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          destination: form.destination,
          startingLocation: form.startingLocation,
          days: daysNum,
          activityPreference: form.activityPreference,
          travelGroup: form.travelGroup,
          budget: form.budget,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "Failed to generate itinerary.");
      }

      const data = await res.json();
      if (typeof window !== "undefined") {
        sessionStorage.setItem("eztravel_itinerary", JSON.stringify(data));
        sessionStorage.setItem(
          "eztravel_plan_params",
          JSON.stringify({
            destination: form.destination,
            startingLocation: form.startingLocation,
            days: daysNum,
            activityPreference: form.activityPreference,
            travelGroup: form.travelGroup,
            budget: form.budget,
          }),
        );
      }
      router.push("/plan/results");
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-50">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-5 py-10 sm:px-8 lg:px-10">
        <header className="mb-10 flex items-center justify-between gap-4">
          <div>
            <Link
              href="/"
              className="text-base text-slate-400 transition hover:text-slate-200"
            >
              ← Back to Eztravel
            </Link>
            <h1 className="mt-2 text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
              Eztravel
            </h1>
            <p className="mt-3 max-w-xl text-base text-slate-300 sm:text-lg">
              The optimized budget planner — generate a personalized, day-by-day itinerary in seconds.
            </p>
          </div>
        </header>

        <main className="flex flex-1 flex-col gap-8 pb-10 lg:flex-row">
          <section
            className="w-full rounded-2xl border border-slate-800 bg-slate-900/60 p-6 shadow-lg shadow-slate-950/60 backdrop-blur-sm sm:p-7 lg:w-[42%] lg:p-8 animate-fade-up"
            style={{ animationDelay: "0.05s", animationFillMode: "both" }}
          >
            <h2 className="text-lg font-semibold text-slate-50 sm:text-xl">
              Trip details
            </h2>
            <p className="mt-2 text-sm text-slate-400 sm:text-base">
              Tell us a bit about your trip and we&apos;ll handle the planning.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <div className="space-y-1.5" ref={destinationWrapperRef}>
                <label
                  htmlFor="destination"
                  className="text-sm font-medium text-slate-200 sm:text-base"
                >
                  Destination
                </label>
                <div className="relative">
                  <input
                    id="destination"
                    name="destination"
                    type="text"
                    required
                    placeholder="e.g. Manali, Manipur, Tokyo"
                    value={form.destination}
                    onChange={handleChange}
                    onFocus={() => {
                      if (destinationSuggestions.length > 0) setDestinationSuggestionsOpen(true);
                    }}
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-4 py-3 text-base text-slate-50 outline-none ring-0 transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/40 sm:text-sm"
                  />
                  {destinationSuggestionsOpen && (
                    <ul
                      className="absolute left-0 right-0 top-full z-[100] mt-1.5 max-h-80 overflow-auto rounded-xl border border-slate-600 bg-slate-800 py-2 shadow-2xl"
                      role="listbox"
                    >
                      {destinationSuggestionsLoading ? (
                        <li className="px-4 py-3 text-base text-slate-400">Searching…</li>
                      ) : destinationSuggestionsToShow.length === 0 ? (
                        <li className="px-4 py-3 text-base text-slate-500">No places found. Try another search.</li>
                      ) : (
                        destinationSuggestionsToShow.map((s, i) => (
                          <li
                            key={`${s.label}-${i}`}
                            role="option"
                            className="cursor-pointer px-4 py-3 text-base text-slate-200 hover:bg-slate-600 hover:text-white"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setForm((prev) => ({ ...prev, destination: s.label }));
                              suppressNextDestinationFetchRef.current = true;
                              destinationQueryRef.current = s.label;
                              setDestinationSuggestionsOpen(false);
                              setDestinationSuggestions([]);
                            }}
                          >
                            {s.label}
                          </li>
                        ))
                      )}
                    </ul>
                  )}
                </div>
              </div>

              <div className="space-y-1.5" ref={startingWrapperRef}>
                <label
                  htmlFor="startingLocation"
                  className="text-sm font-medium text-slate-200 sm:text-base"
                >
                  Starting place
                </label>
                <div className="relative">
                  <input
                    id="startingLocation"
                    name="startingLocation"
                    type="text"
                    required
                    placeholder="e.g. Delhi, Mumbai, New York"
                    value={form.startingLocation}
                    onChange={handleChange}
                    onFocus={() => {
                      if (startingSuggestions.length > 0) setStartingSuggestionsOpen(true);
                    }}
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-4 py-3 text-base text-slate-50 outline-none ring-0 transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/40 sm:text-sm"
                  />
                  {startingSuggestionsOpen && (
                    <ul
                      className="absolute left-0 right-0 top-full z-[100] mt-1.5 max-h-80 overflow-auto rounded-xl border border-slate-600 bg-slate-800 py-2 shadow-2xl"
                      role="listbox"
                    >
                      {startingSuggestionsLoading ? (
                        <li className="px-4 py-3 text-base text-slate-400">Searching…</li>
                      ) : startingSuggestionsToShow.length === 0 ? (
                        <li className="px-4 py-3 text-base text-slate-500">No places found. Try another search.</li>
                      ) : (
                        startingSuggestionsToShow.map((s, i) => (
                          <li
                            key={`${s.label}-${i}`}
                            role="option"
                            className="cursor-pointer px-4 py-3 text-base text-slate-200 hover:bg-slate-600 hover:text-white"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setForm((prev) => ({ ...prev, startingLocation: s.label }));
                              suppressNextStartingFetchRef.current = true;
                              startingQueryRef.current = s.label;
                              setStartingSuggestionsOpen(false);
                              setStartingSuggestions([]);
                            }}
                          >
                            {s.label}
                          </li>
                        ))
                      )}
                    </ul>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="days"
                    className="text-sm font-medium text-slate-200 sm:text-base"
                  >
                    Number of days
                  </label>
                  <input
                    id="days"
                    name="days"
                    type="number"
                    min={1}
                    max={21}
                    placeholder="e.g. 3"
                    value={form.days}
                    onChange={handleChange}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-4 py-3 text-base text-slate-50 outline-none ring-0 transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/40 placeholder:text-slate-500 sm:text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="travelGroup"
                    className="text-sm font-medium text-slate-200 sm:text-base"
                  >
                    Travel group
                  </label>
                  <select
                    id="travelGroup"
                    name="travelGroup"
                    value={form.travelGroup}
                    onChange={handleChange}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-4 py-3 text-base text-slate-50 outline-none ring-0 transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/40 sm:text-sm"
                  >
                    <option value="">Select travel group</option>
                    <option value="solo">Solo</option>
                    <option value="couple">Couple</option>
                    <option value="family">Family</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-sm font-medium text-slate-200 sm:text-base">
                  Activity preference
                </span>
                <div className="grid grid-cols-2 gap-3 text-sm sm:text-base">
                  {[
                    { value: "adventure", label: "Adventure" },
                    { value: "sightseeing", label: "Sightseeing" },
                    { value: "food", label: "Food" },
                    { value: "relaxation", label: "Relaxation" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          activityPreference:
                            option.value as ActivityPreference,
                        }))
                      }
                      className={`rounded-full border px-3 py-1.5 text-left transition ${
                        form.activityPreference === option.value
                          ? "border-sky-400 bg-sky-500/20 text-sky-100"
                          : "border-slate-700 bg-slate-900/60 text-slate-200 hover:border-slate-500"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-sm font-medium text-slate-200 sm:text-base">
                  Budget
                </span>
                <div className="grid grid-cols-3 gap-2 text-sm sm:text-base">
                  {[
                    { value: "low" as const, label: "Low" },
                    { value: "moderate" as const, label: "Moderate" },
                    { value: "high" as const, label: "High" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, budget: option.value }))
                      }
                      className={`rounded-full border px-3 py-2 text-center transition ${
                        form.budget === option.value
                          ? "border-sky-400 bg-sky-500/20 text-sky-100"
                          : "border-slate-700 bg-slate-900/60 text-slate-200 hover:border-slate-500"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <p className="text-xs font-medium text-rose-400 sm:text-sm">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-sky-500 px-5 py-3.5 text-base font-medium text-slate-950 shadow-lg shadow-sky-500/30 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-600 disabled:shadow-none sm:text-sm"
              >
                {loading ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-950/40 border-t-slate-950" />
                    Generating itinerary...
                  </>
                ) : (
                  "Generate itinerary"
                )}
              </button>

              <p className="mt-2 text-[11px] text-slate-500">
                We cache recent requests to keep things fast and reduce AI
                calls.
              </p>
            </form>
          </section>

          <section
            className="relative hidden min-h-[420px] w-full overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40 lg:block lg:flex-1"
            aria-hidden
          >
            <div className="absolute inset-0 flex items-center justify-center">
              {!travelHeroLoaded ? (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900">
                  <div className="h-10 w-10 animate-spin rounded-full border-2 border-slate-600 border-t-amber-400" />
                </div>
              ) : travelHeroUrl ? (
                <img
                  src={travelHeroUrl}
                  alt=""
                  className="h-full w-full object-cover animate-travel-hero"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-gradient-to-br from-slate-800 via-slate-800/90 to-slate-900">
                  <span className="text-6xl opacity-40">✈️</span>
                  <span className="text-sm font-medium uppercase tracking-widest text-slate-500">Travel</span>
                </div>
              )}
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-slate-950/40 pointer-events-none" />
          </section>
        </main>

        <footer className="mt-4 border-t border-slate-800 pt-3 text-center text-[11px] text-slate-500 sm:mt-6 sm:pt-4 sm:text-xs">
          Eztravel · Built with Next.js, Tailwind CSS and Gemini.
        </footer>
      </div>
    </div>
  );
}
