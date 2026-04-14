import { NextRequest, NextResponse } from "next/server";

type LatLon = { lat: number; lon: number };
type Mode = "car" | "bike";

function decodePolyline6(polyline: string): LatLon[] {
  // Decodes OSRM polyline6 (precision 1e-6) geometry into {lat, lon} points.
  // Based on the standard polyline6 decoding algorithm.
  let index = 0;
  const points: LatLon[] = [];

  let lat = 0;
  let lon = 0;

  const nextValue = () => {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = polyline.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < polyline.length);
    // zigzag decode
    const delta = (result & 1) ? ~(result >> 1) : result >> 1;
    return delta;
  };

  while (index < polyline.length) {
    const dLat = nextValue();
    const dLon = nextValue();
    lat += dLat;
    lon += dLon;
    points.push({ lat: lat / 1e6, lon: lon / 1e6 });
  }

  return points;
}

async function osrmRoute(params: { start: LatLon; end: LatLon; mode: Mode }) {
  const profile = params.mode === "car" ? "driving" : "cycling";
  const baseUrl = `https://router.project-osrm.org/route/v1/${profile}`;

  const lon1 = params.start.lon;
  const lat1 = params.start.lat;
  const lon2 = params.end.lon;
  const lat2 = params.end.lat;

  const url = `${baseUrl}/${lon1},${lat1};${lon2},${lat2}?overview=full&geometries=polyline6&steps=false&alternatives=false`;

  const res = await fetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    routes?: {
      distance?: number; // meters
      duration?: number; // seconds
      geometry?: string;
    }[];
  };

  const route = data.routes?.[0];
  if (!route?.distance || !route.geometry) return null;

  return {
    distanceKm: route.distance / 1000,
    polyline: decodePolyline6(route.geometry),
  };
}

export async function POST(req: NextRequest) {
  let body: { start: LatLon; destination: LatLon };
  try {
    body = (await req.json()) as { start: LatLon; destination: LatLon };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body?.start || !body?.destination) {
    return NextResponse.json({ error: "Missing start or destination." }, { status: 400 });
  }

  try {
    const [car, bike] = await Promise.all([
      osrmRoute({ start: body.start, end: body.destination, mode: "car" }),
      osrmRoute({ start: body.start, end: body.destination, mode: "bike" }),
    ]);

    return NextResponse.json({
      car: car
        ? {
            distanceKm: car.distanceKm,
            polyline: car.polyline,
          }
        : null,
      bike: bike
        ? {
            distanceKm: bike.distanceKm,
            polyline: bike.polyline,
          }
        : null,
    });
  } catch {
    return NextResponse.json({ error: "Failed to compute route." }, { status: 500 });
  }
}

