import { z } from "zod";
import { isCategoryValidForMode } from "../categories";
import type { PinCategory } from "../types";

export const floodModeSchema = z.enum(["flash", "monsoon"]);

export const pinCategorySchema = z.enum([
  "flood_ankle",
  "flood_knee",
  "flood_deep",
  "fallen_tree",
  "road_closed",
  "lorong_detour",
  "road_cut_off",
  "boat_access",
  "pps_update",
  "supply_sos",
  "cleared",
]);

export const passabilitySchema = z.enum([
  "all_vehicles",
  "high_clearance",
  "boat_only",
  "impassable",
]);

export const zoneSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must use lowercase letters, numbers, and hyphens")
  .min(3)
  .max(64);

export const createZoneSchema = z.object({
  slug: zoneSlugSchema,
  name: z.string().trim().min(3, "Zone name is too short").max(80),
  state: z.string().trim().min(2).max(40),
  mode: floodModeSchema,
  centerLat: z.number().finite().min(-90).max(90),
  centerLng: z.number().finite().min(-180).max(180),
  defaultZoom: z.number().int().min(6).max(18).default(14),
  corridorRadiusKm: z.number().finite().min(0.5).max(30).default(2.5),
  description: z.string().trim().max(240).optional().default(""),
});

export const createPinSchema = z
  .object({
    zoneSlug: zoneSlugSchema.nullable(),
    mode: floodModeSchema,
    category: pinCategorySchema,
    title: z.string().trim().min(3, "Enter a short headline").max(100),
    streetName: z.string().trim().min(2, "Enter street or lorong name").max(120),
    note: z.string().trim().max(500).optional().default(""),
    detourNote: z.string().trim().max(300).optional().default(""),
    depthCm: z.number().int().min(0).max(600).nullable().optional(),
    passability: passabilitySchema.nullable().optional(),
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    reporterLabel: z.string().trim().max(24).optional().default("ANON"),
    photoDataUrl: z.string().nullable().optional(),
    ttlMinutes: z.number().int().min(30).max(2880).optional(),
    idempotencyKey: z.string().trim().min(6).max(128),
  })
  .refine((data) => isCategoryValidForMode(data.category as PinCategory, data.mode), {
    message: "Selected category does not match active zone mode",
    path: ["category"],
  });

export const votePinSchema = z.object({
  action: z.enum(["confirm", "clear", "flag"]),
  idempotencyKey: z.string().trim().min(6).max(128),
  note: z.string().trim().max(200).optional().default(""),
});
