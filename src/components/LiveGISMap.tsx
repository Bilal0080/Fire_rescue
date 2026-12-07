import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Radio, Search, Users } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PAKISTAN_PROVINCES,
  type DetectedHumanLife,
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

function makeRescueDroneIcon(isDeployed: boolean, survivorCount: number) {
  if (!isDeployed) {
    return L.divIcon({
      className: 'pfr-drone-standby',
      html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:6px;background:#475569;color:#e2e8f0;font-size:9px;font-weight:700;letter-spacing:0.03em;border:1.5px solid #cbd5e1;box-shadow:0 1px 4px rgba(0,0,0,0.3);">UAV</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      popupAnchor: [0, -13],
    });
  }

  const safeCount = Math.max(0, Math.min(99, Math.trunc(survivorCount)));
  const countBadge =
    safeCount > 0
      ? `<span style="position:absolute;bottom:-5px;right:-6px;min-width:16px;height:16px;padding:0 3px;border-radius:4px;background:#f59e0b;color:#0f172a;font-size:9px;font-weight:800;display:flex;align-items:center;justify-content:center;border:1.5px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.35);">${safeCount}</span>`
      : '';

  return L.divIcon({
    className: 'pfr-drone-active',
    html: `<div style="position:relative;width:38px;height:38px;display:flex;align-items:center;justify-content:center;">
      <span class="pfr-pulse-ring" style="position:absolute;inset:0;border-radius:10px;border:2px solid #06b6d4;background:rgba(6,182,212,0.18);"></span>
      <div style="position:relative;width:32px;height:32px;border-radius:8px;background:linear-gradient(135deg,#312e81,#0891b2);color:#ffffff;border:2px solid #67e8f9;box-shadow:0 3px 10px rgba(8,145,178,0.5);display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1;">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"/>
          <circle cx="4" cy="4" r="2"/><circle cx="20" cy="4" r="2"/>
          <circle cx="4" cy="20" r="2"/><circle cx="20" cy="20" r="2"/>
          <rect x="9" y="9" width="6" height="6" rx="1"/>
        </svg>
      </div>
      <span style="position:absolute;top:-4px;right:-4px;width:10px;height:10px;border-radius:9999px;background:#10b981;border:2px solid #ffffff;box-shadow:0 0 6px #10b981;" title="Live Feed Active"></span>
      ${countBadge}
    </div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    popupAnchor: [0, -19],
  });
}

function makeSurvivorMarkerIcon(status: DetectedHumanLife['status']) {
  const isSaved = status === 'SAVED_BY_RESCUE';
  const isGuided = status === 'GUIDED_TO_SAFETY';
  const bg = isSaved ? '#059669' : isGuided ? '#0284c7' : '#d97706';
  const ring = isSaved ? '#a7f3d0' : isGuided ? '#bae6fd' : '#fde68a';
  const tag = isSaved ? 'SAVED' : isGuided ? 'GUIDE' : 'LIFE';
  const pulse = !isSaved
    ? `<span class="pfr-pulse-ring" style="position:absolute;inset:-2px;border-radius:8px;border:2px solid ${bg};"></span>`
    : '';

  return L.divIcon({
    className: 'pfr-survivor-marker',
    html: `<div style="position:relative;width:36px;height:26px;display:flex;align-items:center;justify-content:center;">
      ${pulse}
      <div style="position:relative;padding:0 5px;height:22px;border-radius:6px;background:${bg};color:#ffffff;font-size:9px;font-weight:800;letter-spacing:0.03em;border:1.5px solid ${ring};box-shadow:0 2px 6px rgba(0,0,0,0.4);display:flex;align-items:center;gap:3px;">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
          <circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
        </svg>
        <span>${tag}</span>
      </div>
    </div>`,
    iconSize: [36, 26],
    iconAnchor: [18, 13],
    popupAnchor: [0, -13],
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

  const droneMissionStats = useMemo(() => {
    const activeDrones = drones.filter(
      (d) => d.status !== 'STANDBY' && d.status !== 'MAINTENANCE'
    );
    const liveFeedDrones = activeDrones.filter(
      (d) => d.current_lat !== null && d.current_lng !== null
    );
    let atRiskCount = 0;
    let guidedCount = 0;
    let savedInScanCount = 0;
    let totalSavedHistorical = 0;

    for (const d of drones) {
      totalSavedHistorical += d.lives_saved_count;
      for (const h of d.detected_humans) {
        if (h.status === 'DETECTED_AT_RISK') atRiskCount++;
        else if (h.status === 'GUIDED_TO_SAFETY') guidedCount++;
        else if (h.status === 'SAVED_BY_RESCUE') savedInScanCount++;
      }
    }

    return {
      activeDrones,
      liveFeedCount: liveFeedDrones.length,
      atRiskCount,
      guidedCount,
      savedCount: Math.max(totalSavedHistorical, savedInScanCount),
      totalSurvivorsIdentified: atRiskCount + guidedCount + savedInScanCount,
    };
  }, [drones]);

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

    // Rescue Drones & Drone-Assisted Survivor Identification Markers
    for (const drone of drones) {
      const isDeployed = drone.status !== 'STANDBY' && drone.status !== 'MAINTENANCE';
      const hasLiveFeed = isDeployed && drone.current_lat !== null && drone.current_lng !== null;
      const atRiskCount = drone.detected_humans.filter((h) => h.status !== 'SAVED_BY_RESCUE').length;

      if (drone.current_lat !== null && drone.current_lng !== null) {
        if (isDeployed) {
          L.circle([drone.current_lat, drone.current_lng], {
            radius: 110,
            color: '#0891b2',
            weight: 1.5,
            opacity: 0.55,
            fillColor: '#06b6d4',
            fillOpacity: 0.1,
            dashArray: '4, 5',
          }).addTo(group);
        }

        const marker = L.marker([drone.current_lat, drone.current_lng], {
          icon: makeRescueDroneIcon(isDeployed, drone.detected_humans.length),
          zIndexOffset: isDeployed ? 450 : 100,
        });
        marker.bindPopup(
          buildSafePopupNode(`${drone.callsign}${isDeployed ? ' · ACTIVE MISSION' : ''}`, [
            ['Mission Status', drone.status.replaceAll('_', ' ')],
            ['Live Feed', hasLiveFeed ? 'ONLINE · Thermal & Optical Stream Active' : 'Standby / Feed Offline'],
            ['Instruction', drone.current_instruction ? drone.current_instruction.replaceAll('_', ' ') : 'Standby'],
            ['Target Incident', drone.assigned_incident_id || 'Unassigned'],
            ['Fire Intensity', `${drone.fire_intensity_pct}%`],
            ['Suppressant Load', `${drone.suppressant_load_pct}%`],
            ['Battery', `${drone.battery_pct}%`],
            ['Survivors Identified', `${drone.detected_humans.length} (${atRiskCount} active, ${drone.lives_saved_count} saved)`],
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
              { color: '#0891b2', weight: 2.5, dashArray: '5, 6' }
            ).addTo(group);
          }
        }
      }

      for (const human of drone.detected_humans) {
        const isSaved = human.status === 'SAVED_BY_RESCUE';
        if (drone.current_lat !== null && drone.current_lng !== null && isDeployed) {
          L.polyline(
            [
              [drone.current_lat, drone.current_lng],
              [human.lat, human.lng],
            ],
            {
              color: isSaved ? '#059669' : '#f59e0b',
              weight: 1.5,
              opacity: 0.75,
              dashArray: '2, 4',
            }
          ).addTo(group);
        }

        const hMarker = L.marker([human.lat, human.lng], {
          icon: makeSurvivorMarkerIcon(human.status),
          zIndexOffset: isSaved ? 300 : 500,
        });
        hMarker.bindPopup(
          buildSafePopupNode(`Survivor ID ${human.id}: ${human.label}`, [
            ['Rescue Status', human.status.replaceAll('_', ' ')],
            ['Thermal Identification', human.confidence],
            ['Spotter Drone', drone.callsign],
            ['Live Feed Link', hasLiveFeed ? 'Active Thermal Lock' : 'Last Known Position'],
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
            <strong className="text-cyan-600 dark:text-cyan-400">Active UAV</strong> Live Feed
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-slate-500">UAV</strong> Standby
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-amber-600">LIFE / GUIDE</strong> Survivor Signal
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-emerald-600">SAVED</strong> Rescued
          </span>
          {onPickLocation && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#E52323] font-medium">Click map to pin location</span>
            </>
          )}
        </div>
      </div>

      {/* Specialized Active Rescue Drone Live Feed & Survivor Identification Status Bar */}
      {drones.length > 0 && (
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
              <span
                className={`w-2 h-2 rounded-full ${
                  droneMissionStats.liveFeedCount > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              />
              <Radio
                className={`w-3.5 h-3.5 ${
                  droneMissionStats.liveFeedCount > 0
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-slate-400'
                }`}
              />
              <span>
                {droneMissionStats.liveFeedCount > 0
                  ? `LIVE UAV FEED ACTIVE (${droneMissionStats.liveFeedCount} Deployed)`
                  : 'UAV Telemetry Standby'}
              </span>
            </div>

            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>
                Thermal Survivors:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {droneMissionStats.totalSurvivorsIdentified}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 dark:text-amber-400">
                At Risk: <strong className="font-mono tabular-nums">{droneMissionStats.atRiskCount}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-sky-700 dark:text-sky-400">
                Guided: <strong className="font-mono tabular-nums">{droneMissionStats.guidedCount}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700 dark:text-emerald-400">
                Saved: <strong className="font-mono tabular-nums">{droneMissionStats.savedCount}</strong>
              </span>
            </div>
          </div>

          {droneMissionStats.activeDrones.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {droneMissionStats.activeDrones.map((d) => (
                <button
                  key={d.drone_id}
                  type="button"
                  onClick={() => {
                    if (mapRef.current && d.current_lat !== null && d.current_lng !== null) {
                      mapRef.current.setView([d.current_lat, d.current_lng], 17, { animate: true });
                    }
                  }}
                  className="px-2 py-1 rounded border border-cyan-300 dark:border-cyan-800 bg-white dark:bg-slate-950 text-[11px] font-mono text-cyan-800 dark:text-cyan-300 hover:border-cyan-500 flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>{d.callsign.replace(' [DEMO]', '')}</span>
                  {d.detected_humans.length > 0 && (
                    <span className="text-amber-600 dark:text-amber-400 font-bold">
                      · {d.detected_humans.length} LIFE
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div ref={containerRef} className={`w-full ${heightClass}`} />
    </div>
  );
};
