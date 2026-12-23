import { LocalRepository } from "./local-store";
import { SupabaseRepository } from "./supabase-adapter";
import { getSupabaseUrl } from "../supabase/admin";
import type { DataRepository } from "./types";

let repoInstance: DataRepository | null = null;

export function usesSupabase(): boolean {
  const provider = process.env.DATA_PROVIDER?.trim().toLowerCase();
  if (provider === "local" || provider === "supabase") return provider === "supabase";
  if (provider) throw new Error("DATA_PROVIDER must be local or supabase");

  // A partial Supabase configuration should fail visibly instead of saving reports locally.
  return Boolean(getSupabaseUrl() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export function getRepository(): DataRepository {
  if (repoInstance) return repoInstance;
  if (usesSupabase()) {
    repoInstance = new SupabaseRepository();
  } else {
    repoInstance = new LocalRepository();
  }
  return repoInstance;
}
