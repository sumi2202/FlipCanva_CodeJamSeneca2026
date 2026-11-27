import { initializeApp, getApps, deleteApp } from "firebase/app";
import { getDatabase, ref, onValue } from "firebase/database";

export const CONFIG_STORAGE_KEY = "flipcanvas_custom_firebase_config";

export const ENV_FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "",
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL || "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || ""
};

export const RECOMMENDED_RTDB_RULES = `{
  "rules": {
    "rooms": {
      "$roomId": {
        ".read": true,
        ".write": true
      }
    }
  }
}`;

export function isFirebaseConfigured(config = ENV_FIREBASE_CONFIG) {
  return Boolean(
    config &&
      typeof config === "object" &&
      config.apiKey &&
      !String(config.apiKey).startsWith("YOUR_") &&
      config.databaseURL &&
      !String(config.databaseURL).includes("YOUR_PROJECT_ID") &&
      config.projectId &&
      !String(config.projectId).startsWith("YOUR_")
  );
}

export function resolveActiveFirebaseConfig() {
  const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (isFirebaseConfigured(parsed)) return parsed;
    } catch {
      localStorage.removeItem(CONFIG_STORAGE_KEY);
    }
  }
  return isFirebaseConfigured(ENV_FIREBASE_CONFIG) ? ENV_FIREBASE_CONFIG : null;
}

export function parseFlexibleConfig(rawText) {
  const text = String(rawText || "").trim();
  if (!text) throw new Error("Paste your Firebase config object first.");
  try {
    return JSON.parse(text);
  } catch {
    const jsonish = text
      .replace(/^(const|let|var)\s+\w+\s*=\s*/, "")
      .replace(/;\s*$/, "")
      .replace(/\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'([^'\\]*(\\.[^'\\]*)*)'/g, '"$1"')
      .replace(/,\s*([}\]])/g, "$1");
    return JSON.parse(jsonish);
  }
}

export async function connectFirebase(cfg, onOffsetChange) {
  for (const existing of getApps()) {
    await deleteApp(existing);
  }
  const app = initializeApp(cfg);
  const db = getDatabase(app);
  const offsetRef = ref(db, ".info/serverTimeOffset");
  const unsubscribeOffset = onValue(offsetRef, (snap) => {
    const val = snap.val();
    if (typeof val === "number") {
      onOffsetChange(val);
    }
  });
  return { db, unsubscribeOffset };
}
