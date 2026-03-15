"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";

export type MapMarker = {
  name: string;
  lat: number;
  lon: number;
  type?: "place" | "hotel" | "recommended";
};

type MapViewProps = {
  markers: MapMarker[];
  center?: { lat: number; lon: number };
  className?: string;
};

export default function MapView({ markers, center, className = "" }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !containerRef.current || typeof window === "undefined") return;

    const init = async () => {
      const L = (await import("leaflet")).default;
      await import("leaflet/dist/leaflet.css");

      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }

      const defaultCenter = center ?? (markers[0] ? [markers[0].lat, markers[0].lon] : [20, 77]);
      const lat = Array.isArray(defaultCenter) ? defaultCenter[0] : defaultCenter.lat;
      const lon = Array.isArray(defaultCenter) ? defaultCenter[1] : defaultCenter.lon;

      const map = L.map(containerRef.current).setView([lat, lon], 12);
      mapRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);

      const icon = L.divIcon({
        className: "ez-marker",
        html: `<span style="
          width:24px;height:24px;border-radius:50%;
          background:#f59e0b;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,0.4);
          display:block;margin:-12px 0 0 -12px;
        "></span>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      for (const m of markers) {
        const marker = L.marker([m.lat, m.lon], { icon }).addTo(map);
        marker.bindPopup(`<strong>${escapeHtml(m.name)}</strong>`);
      }

      if (markers.length > 1) {
        const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lon]));
        map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
      }
    };

    init();
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [mounted, markers.length, center?.lat, center?.lon]);

  if (!mounted) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900/50 text-slate-400 ${className}`}
      >
        Loading map…
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`min-h-[400px] w-full rounded-xl border border-slate-800 overflow-hidden bg-slate-900/50 ${className}`}
      style={{ minHeight: "400px" }}
    />
  );
}

function escapeHtml(s: string): string {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}
