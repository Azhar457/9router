export const ORBITAL_PINS_KEY = "9router_orbital_pins_v1";
export const ORBITAL_MAX_PINS = 5;

const DEFAULT_PINS = [
  { type: "page", href: "/dashboard/combos", icon: "layers", label: "Combos" },
  { type: "page", href: "/dashboard/cli-tools", icon: "terminal", label: "CLI" },
  { type: "page", href: "/dashboard/providers", icon: "dns", label: "Providers" },
  { type: "page", href: "/dashboard/endpoint", icon: "api", label: "Endpoint" },
];

const DEFAULT_SNAPSHOT = JSON.stringify(DEFAULT_PINS);

function normalize(pins) {
  const out = [];
  const seen = new Set();
  for (const p of Array.isArray(pins) ? pins : []) {
    if (!p || typeof p.href !== "string" || typeof p.label !== "string") continue;
    const href = p.href.trim();
    if (!href || seen.has(href)) continue;
    seen.add(href);
    out.push({
      type: p.type || "page",
      href,
      icon: typeof p.icon === "string" && p.icon ? p.icon : "link",
      label: p.label.trim().slice(0, 16) || href,
    });
    if (out.length >= ORBITAL_MAX_PINS) break;
  }
  return out;
}

export function loadOrbitalPins() {
  if (typeof window === "undefined") return DEFAULT_PINS;
  try {
    const raw = localStorage.getItem(ORBITAL_PINS_KEY);
    if (!raw) return DEFAULT_PINS;
    const parsed = normalize(JSON.parse(raw));
    return parsed.length ? parsed : DEFAULT_PINS.slice(0, ORBITAL_MAX_PINS);
  } catch {
    return DEFAULT_PINS;
  }
}

let cachedRaw = null;
let cachedSnapshot = DEFAULT_SNAPSHOT;

export function getOrbitalPinsSnapshot() {
  if (typeof window === "undefined") return DEFAULT_SNAPSHOT;
  const raw = localStorage.getItem(ORBITAL_PINS_KEY);
  if (raw === cachedRaw && cachedSnapshot) return cachedSnapshot;
  cachedRaw = raw;
  try {
    if (!raw) { cachedSnapshot = DEFAULT_SNAPSHOT; return cachedSnapshot; }
    const parsed = normalize(JSON.parse(raw));
    cachedSnapshot = JSON.stringify(parsed.length ? parsed : DEFAULT_PINS.slice(0, ORBITAL_MAX_PINS));
  } catch {
    cachedSnapshot = DEFAULT_SNAPSHOT;
  }
  return cachedSnapshot;
}

export function subscribeOrbitalPins(cb) {
  if (typeof window === "undefined") return () => {};
  const handler = (e) => {
    if (!e || e.type !== "storage" || e.key === ORBITAL_PINS_KEY) cb();
  };
  window.addEventListener("orbital-pins-changed", handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener("orbital-pins-changed", handler);
    window.removeEventListener("storage", handler);
  };
}

export function saveOrbitalPins(pins) {
  const next = normalize(pins);
  const value = JSON.stringify(next);
  try { localStorage.setItem(ORBITAL_PINS_KEY, value); } catch {}
  cachedRaw = value;
  cachedSnapshot = value;
  try { window.dispatchEvent(new CustomEvent("orbital-pins-changed")); } catch {}
  return next;
}

export function isOrbitalPinned(href) {
  return loadOrbitalPins().some((p) => p.href === href);
}

export function toggleOrbitalPin(pin) {
  const pins = loadOrbitalPins();
  const idx = pins.findIndex((p) => p.href === pin.href);
  const next = idx >= 0 ? pins.filter((p) => p.href !== pin.href) : [...pins, pin];
  return saveOrbitalPins(next);
}
