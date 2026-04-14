export type PlaceInput = {
  name: string;
  cost: number; // entry fee / estimated expense
  durationHours: number;
  rating: number; // 1..5
  distanceFromCenterKm: number;
};

export type ScoreWeights = {
  rating: number; // weight1
  cost: number; // weight2
  distance: number; // weight3
};

export type ScoredPlace = PlaceInput & { score: number };

export type DayPart = "Morning" | "Afternoon" | "Evening";

export type ItineraryResult = {
  selected: ScoredPlace[];
  totals: {
    cost: number;
    durationHours: number;
  };
  itinerary: Record<DayPart, ScoredPlace[]>;
};

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function safeNumber(n: unknown, fallback = 0): number {
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

function normalizeByMax(values: number[]): number[] {
  const max = Math.max(0, ...values.map((v) => (Number.isFinite(v) ? v : 0)));
  if (max <= 0) return values.map(() => 0);
  return values.map((v) => (Number.isFinite(v) && v > 0 ? v / max : 0));
}

/**
 * Greedy itinerary optimizer with budget + time constraints.
 *
 * Strategy:
 * - Compute score = rating*w1 - cost*w2 - distance*w3 (with optional normalization)
 * - Sort by score descending
 * - Pick in order if cost/time constraints allow
 * - Bucket into Morning/Afternoon/Evening by time caps
 */
export function optimizeItineraryGreedy(params: {
  places: PlaceInput[];
  totalBudget: number; // B
  totalTimeHours: number; // T (per day)
  weights?: Partial<ScoreWeights>;
  normalizeCostAndDistance?: boolean;
  dayPartCaps?: Partial<Record<DayPart, number>>; // fractions of T, e.g. { Morning: 0.4, Afternoon: 0.4, Evening: 0.2 }
}): ItineraryResult {
  const {
    places,
    totalBudget,
    totalTimeHours,
    weights,
    normalizeCostAndDistance = true,
    dayPartCaps,
  } = params;

  const B = Math.max(0, safeNumber(totalBudget, 0));
  const T = Math.max(0, safeNumber(totalTimeHours, 0));

  const w: ScoreWeights = {
    rating: safeNumber(weights?.rating, 1),
    cost: safeNumber(weights?.cost, 1),
    distance: safeNumber(weights?.distance, 1),
  };

  const costs = places.map((p) => Math.max(0, safeNumber(p.cost, 0)));
  const dists = places.map((p) => Math.max(0, safeNumber(p.distanceFromCenterKm, 0)));
  const normCosts = normalizeCostAndDistance ? normalizeByMax(costs) : costs;
  const normDists = normalizeCostAndDistance ? normalizeByMax(dists) : dists;

  const scored: ScoredPlace[] = places.map((p, idx) => {
    const rating = clamp(safeNumber(p.rating, 0), 0, 5);
    const cost = Math.max(0, safeNumber(p.cost, 0));
    const durationHours = Math.max(0, safeNumber(p.durationHours, 0));
    const distanceFromCenterKm = Math.max(0, safeNumber(p.distanceFromCenterKm, 0));

    const score = rating * w.rating - normCosts[idx] * w.cost - normDists[idx] * w.distance;
    return {
      name: String(p.name ?? "").trim(),
      cost,
      durationHours,
      rating,
      distanceFromCenterKm,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: ScoredPlace[] = [];
  let usedCost = 0;
  let usedTime = 0;

  for (const p of scored) {
    if (!p.name) continue;
    if (usedCost + p.cost <= B && usedTime + p.durationHours <= T) {
      selected.push(p);
      usedCost += p.cost;
      usedTime += p.durationHours;
    }
  }

  const capsFrac: Record<DayPart, number> = {
    Morning: clamp(safeNumber(dayPartCaps?.Morning, 0.4), 0, 1),
    Afternoon: clamp(safeNumber(dayPartCaps?.Afternoon, 0.4), 0, 1),
    Evening: clamp(safeNumber(dayPartCaps?.Evening, 0.2), 0, 1),
  };

  const caps: Record<DayPart, number> = {
    Morning: capsFrac.Morning * T,
    Afternoon: capsFrac.Afternoon * T,
    Evening: capsFrac.Evening * T,
  };

  const itinerary: Record<DayPart, ScoredPlace[]> = { Morning: [], Afternoon: [], Evening: [] };
  const used: Record<DayPart, number> = { Morning: 0, Afternoon: 0, Evening: 0 };

  for (const p of selected) {
    if (used.Morning + p.durationHours <= caps.Morning) {
      itinerary.Morning.push(p);
      used.Morning += p.durationHours;
    } else if (used.Afternoon + p.durationHours <= caps.Afternoon) {
      itinerary.Afternoon.push(p);
      used.Afternoon += p.durationHours;
    } else if (used.Evening + p.durationHours <= caps.Evening) {
      itinerary.Evening.push(p);
      used.Evening += p.durationHours;
    }
  }

  return {
    selected,
    totals: { cost: usedCost, durationHours: usedTime },
    itinerary,
  };
}

