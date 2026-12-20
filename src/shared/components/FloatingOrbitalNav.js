"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getOrbitalPinsSnapshot, saveOrbitalPins, subscribeOrbitalPins, ORBITAL_MAX_PINS } from "@/shared/utils/orbitalPins";

const STORAGE_KEY = "9router_orbital_nav_v1";
const DEFAULT = { x: null, y: null, hidden: false, rot: 0 };

const PAGE_OPTIONS = [
  { href: "/dashboard/combos", icon: "layers", label: "Combos" },
  { href: "/dashboard/cli-tools", icon: "terminal", label: "CLI" },
  { href: "/dashboard/providers", icon: "dns", label: "Providers" },
  { href: "/dashboard/endpoint", icon: "api", label: "Endpoint" },
  { href: "/dashboard/usage", icon: "bar_chart", label: "Usage" },
  { href: "/dashboard/quota", icon: "data_usage", label: "Quota" },
  { href: "/dashboard/settings", icon: "settings", label: "Settings" },
  { href: "/dashboard/translator", icon: "translate", label: "Translator" },
];

function loadState() {
  if (typeof window === "undefined") return DEFAULT;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT;
    const p = JSON.parse(raw);
    return {
      x: Number.isFinite(p.x) ? p.x : null,
      y: Number.isFinite(p.y) ? p.y : null,
      hidden: !!p.hidden,
      rot: Number.isFinite(p.rot) ? p.rot : 0,
    };
  } catch {
    return DEFAULT;
  }
}
function saveState(next) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {} }

const getPinsServer = () => "[]";

export default function FloatingOrbitalNav() {
  const router = useRouter();
  const pathname = usePathname();
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const pinsRaw = useSyncExternalStore(subscribeOrbitalPins, getOrbitalPinsSnapshot, getPinsServer);
  const pins = JSON.parse(pinsRaw);

  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [hidden, setHidden] = useState(() => loadState().hidden);
  const [pos, setPos] = useState(() => {
    const s = loadState();
    if (typeof window === "undefined") return { x: 0, y: 0 };
    return { x: s.x ?? Math.max(12, window.innerWidth - 120), y: s.y ?? Math.max(12, window.innerHeight - 140) };
  });
  const [rot, setRot] = useState(() => loadState().rot);

  const navRef = useRef(null);
  const dragRef = useRef({ active: false, moved: false, sx: 0, sy: 0, ox: 0, oy: 0, pid: null });
  const rotRef = useRef({ active: false, startAngle: 0, startRot: 0, pid: null });
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [rotating, setRotating] = useState(false);

  useEffect(() => { if (mounted) saveState({ x: pos.x, y: pos.y, hidden, rot }); }, [pos.x, pos.y, hidden, rot, mounted]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => { if (!navRef.current?.contains(e.target)) { setOpen(false); setManage(false); } };
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  const clamp = (x, y) => {
    const pad = 40;
    const size = 80;
    return {
      x: Math.min(Math.max(pad, window.innerWidth - pad - size), Math.max(pad, x)),
      y: Math.min(Math.max(pad, window.innerHeight - pad - size), Math.max(pad, y)),
    };
  };

  const onHubPointerDown = (e) => {
    if (e.button !== 0) return;
    dragRef.current = { active: true, moved: false, sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y, pid: e.pointerId };
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onHubPointerMove = (e) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
    setPos(clamp(d.ox + dx, d.oy + dy));
  };
  const onHubPointerUp = (e) => {
    const d = dragRef.current;
    if (!d.active) return;
    const wasDrag = d.moved;
    dragRef.current.active = false;
    setDragging(false);
    try { e.currentTarget.releasePointerCapture?.(d.pid); } catch {}
    if (wasDrag) {
      suppressClickRef.current = true;
      setPos((p) => clamp(p.x, p.y));
    }
  };
  const onHubClick = (e) => {
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    e.stopPropagation();
    setOpen((v) => !v);
    setManage(false);
  };

  // rotate via ring
  const onRingPointerDown = (e) => {
    if (!open || e.button !== 0) return;
    const rect = navRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    rotRef.current = { active: true, startAngle: Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI, startRot: rot, pid: e.pointerId };
    setRotating(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onRingPointerMove = (e) => {
    const r = rotRef.current;
    if (!r.active) return;
    const rect = navRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const cur = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
    setRot(r.startRot + (cur - r.startAngle));
  };
  const onRingPointerUp = (e) => {
    const r = rotRef.current;
    if (!r.active) return;
    r.active = false;
    setRotating(false);
    try { e.currentTarget.releasePointerCapture?.(r.pid); } catch {}
  };

  const updatePins = (next) => { saveOrbitalPins(next); };
  const addPin = (opt) => updatePins([...pins, { type: "page", ...opt }]);
  const removePin = (href) => updatePins(pins.filter((p) => p.href !== href));
  const movePin = (idx, delta) => { const j = idx + delta; if (j < 0 || j >= pins.length) return; const next=[...pins]; [next[idx],next[j]]=[next[j],next[idx]]; updatePins(next); };
  const replacePin = (idx, opt) => { const next=[...pins]; next[idx] = { ...next[idx], type:"page", ...opt }; updatePins(next); };

  if (!mounted) return null;
  if (hidden) {
    return (
      <button type="button" onClick={() => setHidden(false)} className="fixed bottom-4 right-4 z-[70] flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-2 text-xs font-medium text-text-muted shadow-lg hover:text-primary hover:border-primary/40" title="Show quick nav">
        <span className="material-symbols-outlined text-[16px]">apps</span>
        <span>Quick nav</span>
      </button>
    );
  }

  const shown = pins.slice(0, ORBITAL_MAX_PINS);
  const radius = 115;
  const total = Math.max(shown.length, 1);
  const items = shown.map((item, i) => {
    const angle = ((i * (360 / total)) - 90) * Math.PI / 180;
    return { ...item, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, d: i * 35 };
  });

  return (
    <div
      ref={navRef}
      className="fixed z-[70] select-none"
      style={{
        left: 0, top: 0,
        width: 80, height: 80,
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        // @ts-ignore custom props for CSS-like calc in inline styles
        ["--manual-rot"]: `${rot}deg`,
      }}
    >
      {/* drag ring for rotation */}
      <div
        onPointerDown={(e) => { if (e.target === e.currentTarget) onRingPointerDown(e); }}
        onPointerMove={onRingPointerMove}
        onPointerUp={onRingPointerUp}
        onPointerCancel={onRingPointerUp}
        className="absolute rounded-full border border-dashed border-primary/30"
        style={{
          width: 280, height: 280, top: -100, left: -100,
          opacity: open ? 1 : 0,
          transform: open ? "scale(1)" : "scale(0.5)",
          pointerEvents: open ? "auto" : "none",
          transition: "all 0.4s ease",
          background: "radial-gradient(circle, transparent 30%, rgba(0,0,0,0.06) 100%)",
          touchAction: "none",
          cursor: open ? "alias" : "default",
          zIndex: 10,
        }}
        title="Drag ring to rotate"
      />

      {/* orbit track (rotates) */}
      <div
        className="absolute inset-0"
        style={{
          pointerEvents: "none",
          zIndex: 50,
          transform: `rotate(calc(${open ? 360 : 0}deg + ${rot}deg))`,
          transition: (rotating || dragging) ? "none" : "transform 0.7s cubic-bezier(0.34, 1.56, 0.64, 1)",
        }}
      >
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          const counterRot = `rotate(calc(-1 * (${open ? 360 : 0}deg + ${rot}deg)))`;
          return (
            <a
              key={`${item.href}-${item.label}`}
              href={item.href}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); router.push(item.href); setOpen(false); setManage(false); }}
              className={`absolute flex flex-col items-center justify-center rounded-full border backdrop-blur-md no-underline ${active ? "text-primary" : "text-text-muted hover:text-primary"}`}
              style={{
                width: 56, height: 56,
                top: "calc(50% - 28px)", left: "calc(50% - 28px)",
                background: active ? "color-mix(in srgb, var(--primary) 14%, var(--surface))" : "color-mix(in srgb, var(--surface) 92%, transparent)",
                borderColor: active ? "color-mix(in srgb, var(--primary) 50%, transparent)" : "var(--border)",
                boxShadow: "0 4px 15px rgba(0,0,0,0.12)",
                transform: open ? `translate(${item.x}px, ${item.y}px) scale(1) ${counterRot}` : "translate(0px, 0px) scale(0.5) rotate(0deg)",
                opacity: open ? 1 : 0,
                pointerEvents: open ? "auto" : "none",
                transition: rotating ? "none" : `all 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) ${open ? item.d : 0}ms`,
                cursor: "pointer",
                zIndex: 60,
              }}
              title={item.label}
            >
              <span className="material-symbols-outlined text-[20px] leading-none" style={{ filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.25))" }}>{item.icon || "link"}</span>
              <span className="absolute whitespace-nowrap text-[10px] font-semibold" style={{ bottom: -20, textShadow: "0 1px 2px rgba(0,0,0,0.4)", opacity: open ? 1 : 0, transition: `opacity 0.3s ease ${open ? item.d + 100 : 0}ms` }}>{item.label}</span>
            </a>
          );
        })}
      </div>

      {/* hub */}
      <button
        type="button"
        onPointerDown={onHubPointerDown}
        onPointerMove={onHubPointerMove}
        onPointerUp={onHubPointerUp}
        onPointerCancel={onHubPointerUp}
        onClick={onHubClick}
        className="absolute top-1/2 left-1/2 flex items-center justify-center rounded-full border shadow-xl"
        style={{
          width: 64, height: 64,
          transform: `translate(-50%, -50%) scale(${open ? 0.9 : 1}) ${open ? "rotate(135deg)" : "rotate(0deg)"}`,
          background: open ? "color-mix(in srgb, var(--primary) 25%, var(--surface))" : "color-mix(in srgb, var(--surface) 92%, transparent)",
          borderColor: open ? "color-mix(in srgb, var(--primary) 60%, transparent)" : "var(--border)",
          color: open ? "var(--primary)" : "var(--text-main)",
          transition: "all 0.4s cubic-bezier(0.68, -0.55, 0.265, 1.55)",
          touchAction: "none",
          zIndex: 100,
          cursor: dragging ? "grabbing" : "pointer",
        }}
        aria-label="Quick navigation"
        aria-expanded={open}
        title={open ? "Close / drag to move" : "Open quick nav / drag to move"}
      >
        <span className="material-symbols-outlined text-[30px]">add</span>
      </button>

      {/* controls */}
      <button type="button" onClick={(e) => { e.stopPropagation(); setManage((v) => !v); }} className={`absolute flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-text-muted hover:text-primary shadow transition-opacity ${open ? "opacity-100" : "opacity-0 pointer-events-none"}`} style={{ top: -8, left: -8, zIndex: 110 }} title="Manage quick nav" aria-label="Manage quick nav">
        <span className="material-symbols-outlined text-[13px]">tune</span>
      </button>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(false); setManage(false); setHidden(true); }} className={`absolute flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-text-muted hover:text-red-500 shadow transition-opacity ${open ? "opacity-100" : "opacity-0 pointer-events-none"}`} style={{ top: -8, right: -8, zIndex: 110 }} title="Hide quick nav" aria-label="Hide quick nav">
        <span className="material-symbols-outlined text-[13px]">visibility_off</span>
      </button>

      {/* manager */}
      {open && manage && (
        <div className="absolute left-1/2 top-[96px] w-72 -translate-x-1/2 rounded-xl border border-border bg-surface/95 p-3 shadow-2xl backdrop-blur-md" style={{ zIndex: 120 }}>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-text-main">Quick nav ({pins.length}/{ORBITAL_MAX_PINS})</p>
            <span className="text-[10px] text-text-muted">drag hub move / ring rotate</span>
          </div>
          <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto">
            {pins.map((p, idx) => (
              <div key={`${p.href}-${idx}`} className="flex items-center gap-1.5 rounded-md border border-border/70 bg-black/[0.02] dark:bg-white/[0.02] px-2 py-1">
                <span className="material-symbols-outlined text-[14px] text-primary">{p.icon || "link"}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-text-main">{p.label}</span>
                <select value={PAGE_OPTIONS.some((o) => o.href === p.href) ? p.href : ""} onChange={(e) => { const opt = PAGE_OPTIONS.find((o) => o.href === e.target.value); if (opt) replacePin(idx, opt); }} className="w-20 rounded border border-border bg-surface px-1 py-0.5 text-[10px] text-text-muted" title="Replace">
                  <option value="">replace…</option>
                  {PAGE_OPTIONS.map((o) => <option key={o.href} value={o.href}>{o.label}</option>)}
                </select>
                <button type="button" onClick={() => movePin(idx, -1)} className="p-0.5 text-text-muted hover:text-primary" title="Up"><span className="material-symbols-outlined text-[13px]">arrow_upward</span></button>
                <button type="button" onClick={() => movePin(idx, 1)} className="p-0.5 text-text-muted hover:text-primary" title="Down"><span className="material-symbols-outlined text-[13px]">arrow_downward</span></button>
                <button type="button" onClick={() => removePin(p.href)} className="p-0.5 text-text-muted hover:text-red-500" title="Remove"><span className="material-symbols-outlined text-[13px]">close</span></button>
              </div>
            ))}
            {pins.length === 0 && <p className="text-[11px] text-text-muted">No pinned items.</p>}
          </div>
          <div className="mt-2 border-t border-border/70 pt-2">
            <p className="mb-1 text-[10px] font-medium text-text-muted">Add page</p>
            <div className="flex flex-wrap gap-1">
              {PAGE_OPTIONS.map((o) => {
                const exists = pins.some((p) => p.href === o.href);
                const full = pins.length >= ORBITAL_MAX_PINS;
                return (
                  <button key={o.href} type="button" disabled={exists || full} onClick={() => addPin(o)} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ${exists || full ? "border-border/50 text-text-muted/50 cursor-not-allowed" : "border-border text-text-muted hover:text-primary hover:border-primary/40"}`} title={exists ? "Already added" : full ? `Max ${ORBITAL_MAX_PINS}` : `Add ${o.label}`}>
                    <span className="material-symbols-outlined text-[12px]">{o.icon}</span>{o.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] text-text-muted">Pin CLI tool from CLI Tools page (max 5 total).</p>
          </div>
        </div>
      )}
    </div>
  );
}
