import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm";

// Client-side publishable key only. Never add service-role or OAuth secrets here.
const SUPABASE_URL = "https://kkxowuzdszjjwtriezuk.supabase.co";
const SUPABASE_KEY = "sb_publishable_GGNIXHDQA0HeXwPhngJf7w_dhdqEavu";
const PREFERENCE = "investhub-remember";
const STORAGE_KEY = "investhub-auth-v1";

export const LOGIN_URL = new URL("./index.html", import.meta.url).href;
export const DASHBOARD_URL = new URL("./dashboard.html", import.meta.url).href;
export const RECOVERY_URL = LOGIN_URL + "?mode=recovery";

export function rememberPreference() {
  return localStorage.getItem(PREFERENCE) === "yes";
}

export function initializeAuth(remember = rememberPreference()) {
  localStorage.setItem(PREFERENCE, remember ? "yes" : "no");
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      storage: remember ? localStorage : sessionStorage,
      storageKey: STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: "pkce"
    }
  });
}
