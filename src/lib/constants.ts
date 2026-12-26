import type { EmergencyContact, Zone } from "./types";

export const APP_NAME = "ARAS AIR";
export const APP_TAGLINE = "Street-level flood dispatch board for Malaysia";
export const DEFAULT_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const TILE_URL_TEMPLATE =
  process.env.NEXT_PUBLIC_TILE_URL ||
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const TILE_ATTRIBUTION =
  process.env.NEXT_PUBLIC_TILE_ATTRIBUTION ||
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';

export const OFFLINE_TILES_ENABLED =
  process.env.NEXT_PUBLIC_OFFLINE_TILES === "true" &&
  !/(^|\.)openstreetmap\.org$/i.test(new URL(TILE_URL_TEMPLATE, "https://localhost").hostname);

export const TILE_CACHE_NAME = "aras-air-tiles-v1";
export const SHELL_CACHE_NAME = "aras-air-shell-v1";
export const API_CACHE_NAME = "aras-air-api-v1";

export const SAFETY_DISCLAIMER =
  "Community reports may be outdated or inaccurate. Never drive or wade through moving water. Follow official instructions from PDRM, BOMBA, NADMA, and JPS.";

export const SAFETY_DISCLAIMER_SHORT =
  "Community reports are unofficial. Do not cross moving water. Follow PDRM, BOMBA, NADMA and JPS.";

export const PDPA_NOTICE =
  "No login, email, phone number, or IC required. Uploaded photos are compressed on-device and re-encoded to strip EXIF/GPS metadata.";

export const CLIENT_COOLDOWN_MS = 30_000;
export const DUPLICATE_RADIUS_METERS = 40;
export const NEARBY_REPORT_RADIUS_KM = 20;
export const AUTO_CLEAR_VOTE_THRESHOLD = 3;
export const MAX_UPLOAD_BYTES = 1_500_000; // 1.5 MB after compression ceiling (usually ~120-280 KB)

export const JPS_INFOBANJIR_NUMBER = "03-4289 5400";

export const MALAYSIA_EMERGENCY_CONTACTS: EmergencyContact[] = [
  {
    id: "bomba",
    code: "BOMBA",
    name: "Jabatan Bomba dan Penyelamat Malaysia",
    number: "999",
    channel: "MERS 999 (Voice)",
    notes: "Water rescue, trapped persons, fallen trees blocking urgent access.",
  },
  {
    id: "pdrm",
    code: "PDRM",
    name: "Polis Diraja Malaysia",
    number: "999",
    channel: "MERS 999 (Voice)",
    notes: "Road closures, evacuation orders, traffic control, missing persons.",
  },
  {
    id: "apm-nadma",
    code: "APM / NADMA",
    name: "Angkatan Pertahanan Awam / NADMA",
    number: "03-8064 2400",
    channel: "NDCC 24h Hotline / 999",
    notes: "Disaster operations coordination, PPS shelter status, rescue logistics.",
    url: "https://www.nadma.gov.my",
  },
  {
    id: "jps-infobanjir",
    code: "JPS",
    name: "Public InfoBanjir (JPS Malaysia)",
    number: JPS_INFOBANJIR_NUMBER,
    channel: "Reference Portal / Office",
    notes: "Official river levels, rainfall gauges, and flood warning stations.",
    url: "https://publicinfobanjir.water.gov.my",
  },
];

export const MALAYSIAN_STATES = [
  "Selangor",
  "WP Kuala Lumpur",
  "WP Putrajaya",
  "Kelantan",
  "Terengganu",
  "Pahang",
  "Johor",
  "Kedah",
  "Perak",
  "Pulau Pinang",
  "Negeri Sembilan",
  "Melaka",
  "Perlis",
  "Sabah",
  "Sarawak",
  "WP Labuan",
];
export const MALAYSIA_OVERVIEW: Zone = {
  id: "",
  slug: "",
  name: "Malaysia overview",
  state: "Malaysia",
  mode: "flash",
  centerLat: 4.2,
  centerLng: 109.5,
  defaultZoom: 4,
  corridorRadiusKm: 0,
  description: "",
  isSeeded: false,
  createdAt: "",
  updatedAt: "",
};
