import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Search } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PAKISTAN_PROVINCES,
  type FireEngine,
  type FireStation,
  type GeoRegion,
  type HospitalRecord,
  type Incident,
  type RescueDrone,
} from '../types/pfr.ts';

interface LiveGISMapProps {
  incidents: Incident[];
  stations: FireStation[];
  engines?: FireEngine[];
  drones?: RescueDrone[];
  hospitals?: HospitalRecord[];
  regions?: GeoRegion[];
  selectedIncidentId?: string | null;
  onSelectIncident?: (incident: Incident) => void;
  pickedCoords?: { lat: number; lng: number } | null;
  onPickLocation?: (lat: number, lng: number) => void;
  showHospitals?: boolean;
  heightClass?: string;
  centerOverride?: [number, number] | null;
  zoomOverride?: number;
}

function makeDivIcon(bg: string, label: string, ring = '#ffffff') {
  return L.divIcon({
    className: 'pfr-custom-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;font-size:11px;font-weight:700;border:2px solid ${ring};box-shadow:0 2px 6px rgba(0,0,0,0.35);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function buildSafePopupNode(title: string, rows: Array<[string, string]>): HTMLElement {
  const wrap = document.createElement('div');
  wrap.style.minWidth = '210px';
  wrap.style.fontSize = '12px';
  wrap.style.lineHeight = '1.45';

  const heading = document.createElement('div');
  heading.style.fontWeight = '700';
  heading.style.marginBottom = '6px';
  heading.style.color = '#0f172a';
  heading.textContent = title;
  wrap.appendChild(heading);

  for (const [k, v] of rows) {
    const line = document.createElement('div');
    line.style.marginBottom = '2px';
    line.style.color = '#334155';
    const keySpan = document.createElement('span');
    keySpan.style.fontWeight = '600';
    keySpan.textContent = `${k}: `;
    const valSpan = document.createElement('span');
    valSpan.textContent = v;
    line.appendChild(keySpan);
    line.appendChild(valSpan);
    wrap.appendChild(line);
  }
  return wrap;
}

export const LiveGISMap: React.FC<LiveGISMapProps> = ({
  incidents,
  stations,
  engines = [],
  drones = [],
  hospitals = [],
  regions = [],
  selectedIncidentId,
  onSelectIncident,
  pickedCoords,
  onPickLocation,
  showHospitals = false,
  heightClass = 'h-[420px]',
  centerOverride,
  zoomOverride,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const pickHandlerRef = useRef(onPickLocation);
  pickHandlerRef.current = onPickLocation;

  const [provinceFilter, setProvinceFilter] = useState<string>('');
  const [cityFilter, setCityFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      if (provinceFilter && inc.province !== provinceFilter) return false;
      if (cityFilter && inc.city !== cityFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${inc.incident_id} ${inc.city} ${inc.district} ${inc.address} ${inc.incident_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [incidents, provinceFilter, cityFilter, searchQuery]);

  const filteredStations = useMemo(() => {
    return stations.filter((s) => {
      if (provinceFilter && s.province !== provinceFilter) return false;
      if (cityFilter && s.city !== cityFilter) return false;
      return true;
    });
  }, [stations, provinceFilter, cityFilter]);

  const availableCities = useMemo(() => {
    const set = new Set<string>();
    regions.forEach((r) => {
      if (!provinceFilter || r.province === provinceFilter) set.add(r.city);
    });
    stations.forEach((s) => {
      if (!provinceFilter || s.province === provinceFilter) set.add(s.city);
    });
    return Array.from(set).sort();
  }, [regions, stations, provinceFilter]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: centerOverride || [30.3753, 69.3451],
      zoom: zoomOverride || 5,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on('click', (evt: L.LeafletMouseEvent) => {
      if (pickHandlerRef.current) {
        pickHandlerRef.current(
          Math.round(evt.latlng.lat * 100000) / 100000,
          Math.round(evt.latlng.lng * 100000) / 100000
        );
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current) return;
    if (centerOverride) {
      mapRef.current.setView(centerOverride, zoomOverride || 13, { animate: true });
    }
  }, [centerOverride, zoomOverride]);

  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();

    // Cluster visual circles if multiple incidents share a city when zoomed out
    const cityCounts = new Map<string, number>();
    filteredIncidents.forEach((i) => {
      if (i.incident_status !== 'INCIDENT RESOLVED' && i.incident_status !== 'CANCELLED') {
        cityCounts.set(i.city, (cityCounts.get(i.city) || 0) + 1);
      }
    });

    // Stations
    for (const st of filteredStations) {
      const marker = L.marker([st.latitude, st.longitude], {
        icon: makeDivIcon('#101B2D', 'FS', st.operational_status === 'OPERATIONAL' ? '#38bdf8' : '#f59e0b'),
      });
      marker.bindPopup(
        buildSafePopupNode(st.station_name, [
          ['City / Province', `${st.city}, ${st.province}`],
          ['Verification', st.verification_status],
          ['Status', st.operational_status],
          ['Address', st.address],
          ['Contact', st.official_phone],
        ])
      );
      marker.addTo(group);
    }

    // Hospitals (optional safety layer)
    if (showHospitals) {
      for (const hosp of hospitals) {
        const marker = L.marker([hosp.latitude, hosp.longitude], {
          icon: makeDivIcon('#047857', 'H', '#a7f3d0'),
        });
        marker.bindPopup(
          buildSafePopupNode(hosp.name, [
            ['City', `${hosp.city}, ${hosp.province}`],
            ['Note', hosp.emergency_note],
          ])
        );
        marker.addTo(group);
      }
    }

    // Authorized live vehicles
    for (const eng of engines) {
      if (eng.gps_authorized && eng.current_lat !== null && eng.current_lng !== null) {
        const marker = L.marker([eng.current_lat, eng.current_lng], {
          icon: makeDivIcon('#2563EB', 'TRK', '#bfdbfe'),
        });
        marker.bindPopup(
          buildSafePopupNode(eng.vehicle_number, [
            ['Type', eng.engine_type],
            ['Status', eng.availability],
            ['Assigned Incident', eng.assigned_incident_id || 'Standby'],
            ['Last GPS', eng.gps_updated_at ? new Date(eng.gps_updated_at).toLocaleTimeString() : 'Live'],
          ])
        );
        marker.addTo(group);
      }
    }

    // Incidents
    for (const inc of filteredIncidents) {
      const isClosed = inc.incident_status === 'INCIDENT RESOLVED' || inc.incident_status === 'CANCELLED';
      const color = isClosed
        ? '#64748b'
        : inc.severity === 'CRITICAL'
        ? '#E52323'
        : inc.severity === 'HIGH'
        ? '#EA580C'
        : inc.severity === 'MEDIUM'
        ? '#D97706'
        : '#0284C7';
      const isSelected = inc.incident_id === selectedIncidentId;

      const marker = L.marker([inc.latitude, inc.longitude], {
        icon: makeDivIcon(color, isClosed ? 'OK' : '!', isSelected ? '#fde047' : '#ffffff'),
      });
      marker.bindPopup(
        buildSafePopupNode(`${inc.incident_id}${inc.is_demo ? ' [DEMO]' : ''}`, [
          ['Type', inc.incident_type],
          ['Severity', inc.severity],
          ['Status', inc.incident_status],
          ['Location', `${inc.address} (${inc.city})`],
          ['Affected', inc.affected_people !== null ? String(inc.affected_people) : 'Not reported'],
          ['Station', inc.assigned_station_name || 'Awaiting assignment'],
          ['Reported', new Date(inc.created_at).toLocaleString()],
        ])
      );
      marker.on('click', () => {
        onSelectIncident?.(inc);
      });
      marker.addTo(group);

      // Draw navigation polyline if selected and has assigned station or active vehicle
      if (isSelected) {
        const assignedStation = stations.find((s) => s.station_id === inc.assigned_station_id);
        const assignedEngine = engines.find(
          (e) => e.assigned_incident_id === inc.incident_id && e.gps_authorized && e.current_lat !== null && e.current_lng !== null
        );
        const originLatLng: [number, number] | null =
          assignedEngine && assignedEngine.current_lat !== null && assignedEngine.current_lng !== null
            ? [assignedEngine.current_lat, assignedEngine.current_lng]
            : assignedStation
            ? [assignedStation.latitude, assignedStation.longitude]
            : null;

        if (originLatLng) {
          L.polyline([originLatLng, [inc.latitude, inc.longitude]], {
            color: '#E52323',
            weight: 3,
            dashArray: '6, 8',
          }).addTo(group);
        }
      }
    }

    // Manual picked location pin
    if (pickedCoords) {
      const pin = L.marker([pickedCoords.lat, pickedCoords.lng], {
        icon: makeDivIcon('#E52323', 'PIN', '#fef08a'),
      });
      pin.bindPopup(
        buildSafePopupNode('Selected Emergency Location', [
          ['Latitude', pickedCoords.lat.toFixed(5)],
          ['Longitude', pickedCoords.lng.toFixed(5)],
        ])
      );
      pin.addTo(group);
    }

    // Rescue Drones & Detected Human Lives
    for (const drone of drones) {
      if (drone.current_lat !== null && drone.current_lng !== null) {
        const isDeployed = drone.status !== 'STANDBY' && drone.status !== 'MAINTENANCE';
        const marker = L.marker([drone.current_lat, drone.current_lng], {
          icon: makeDivIcon(isDeployed ? '#4F46E5' : '#475569', 'DRN', isDeployed ? '#a5b4fc' : '#cbd5e1'),
        });
        marker.bindPopup(
          buildSafePopupNode(drone.callsign, [
            ['Status', drone.status],
            ['Instruction', drone.current_instruction || 'Standby'],
            ['Fire Intensity', `${drone.fire_intensity_pct}%`],
            ['Suppressant Load', `${drone.suppressant_load_pct}%`],
            ['Battery', `${drone.battery_pct}%`],
            ['Human Lives Saved', String(drone.lives_saved_count)],
          ])
        );
        marker.addTo(group);

        if (drone.assigned_incident_id) {
          const targetInc = filteredIncidents.find((i) => i.incident_id === drone.assigned_incident_id);
          if (targetInc) {
            L.polyline(
              [
                [drone.current_lat, drone.current_lng],
                [targetInc.latitude, targetInc.longitude],
              ],
              { color: '#4F46E5', weight: 2.5, dashArray: '4, 6' }
            ).addTo(group);
          }
        }
      }

      for (const human of drone.detected_humans) {
        const isSaved = human.status === 'SAVED_BY_RESCUE';
        const hMarker = L.marker([human.lat, human.lng], {
          icon: makeDivIcon(isSaved ? '#059669' : '#D97706', isSaved ? 'OK' : 'LIFE', '#ffffff'),
        });
        hMarker.bindPopup(
          buildSafePopupNode(human.label, [
            ['Rescue Status', human.status.replaceAll('_', ' ')],
            ['Detection', human.confidence],
            ['Drone Unit', drone.callsign],
            ['Coordinates', `${human.lat.toFixed(5)}, ${human.lng.toFixed(5)}`],
          ])
        );
        hMarker.addTo(group);
      }
    }
  }, [filteredIncidents, filteredStations, engines, drones, hospitals, showHospitals, selectedIncidentId, pickedCoords, stations, onSelectIncident]);

  const handleCityZoom = (city: string) => {
    setCityFilter(city);
    if (!mapRef.current) return;
    if (!city) {
      mapRef.current.setView([30.3753, 69.3451], 5);
      return;
    }
    const region = regions.find((r) => r.city === city);
    const station = stations.find((s) => s.city === city);
    if (region) {
      mapRef.current.setView([region.latitude, region.longitude], 12);
    } else if (station) {
      mapRef.current.setView([station.latitude, station.longitude], 12);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, city, address..."
              aria-label="Search map incidents"
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#E52323]"
            />
          </div>

          <select
            value={provinceFilter}
            onChange={(e) => {
              setProvinceFilter(e.target.value);
              setCityFilter('');
            }}
            aria-label="Filter by province"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          >
            <option value="">All Provinces / Regions</option>
            {PAKISTAN_PROVINCES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={cityFilter}
            onChange={(e) => handleCityZoom(e.target.value)}
            aria-label="Filter by city"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          >
            <option value="">All Cities / Districts</option>
            {availableCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setProvinceFilter('');
              setCityFilter('');
              setSearchQuery('');
              mapRef.current?.setView([30.3753, 69.3451], 5);
            }}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 flex items-center gap-1"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            Pakistan View
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span>
            <strong className="text-[#E52323]">!</strong> Fire Incident
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-[#101B2D] dark:text-sky-400">FS</strong> Fire Station
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-blue-600">TRK</strong> Authorized Unit
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-indigo-600 dark:text-indigo-400">DRN</strong> Rescue Drone
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-amber-600">LIFE</strong> Human Life Signal
          </span>
          {onPickLocation && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#E52323] font-medium">Click map to pin location</span>
            </>
          )}
        </div>
      </div>

      <div ref={containerRef} className={`w-full ${heightClass}`} />
    </div>
  );
};
