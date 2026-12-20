"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Card } from "@/shared/components";
import { isOrbitalPinned, toggleOrbitalPin } from "@/shared/utils/orbitalPins";

// Derive simple connected/configured/not-installed status from API payload
function getStatus(status, tool) {
  if (tool?.configType === "guide") return { label: "Guide", cls: "bg-blue-500/10 text-blue-600 dark:text-blue-400" };
  if (!status) return { label: "Unknown", cls: "bg-gray-500/10 text-gray-500" };
  if (!status.installed) return { label: "Not installed", cls: "bg-gray-500/10 text-gray-500" };
  if (status.has9Router) return { label: "Connected", cls: "bg-green-500/10 text-green-600 dark:text-green-400" };
  return { label: "Not configured", cls: "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400" };
}

export default function ToolSummaryCard({ toolId, tool, status }) {
  const s = getStatus(status, tool);
  const href = `/dashboard/cli-tools/${toolId}`;
  const pin = { type: "cli", href, icon: "terminal", label: tool.name || toolId };
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const sync = () => setPinned(isOrbitalPinned(href));
    sync();
    window.addEventListener("orbital-pins-changed", sync);
    return () => window.removeEventListener("orbital-pins-changed", sync);
  }, [href]);

  return (
    <Card padding="sm" className="h-full overflow-hidden hover:border-primary/50 transition-colors">
      <div className="flex h-full flex-col gap-2">
        <div className="flex items-center gap-3">
          <Link href={href} className="flex items-center gap-3 min-w-0 flex-1">
            <div className="size-8 flex items-center justify-center shrink-0">
              {tool.image ? (
                <Image src={tool.image} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-lg" sizes="32px" onError={(e) => { e.target.style.display = "none"; }} loading="lazy" decoding="async" />
              ) : tool.icon ? (
                <span className="material-symbols-outlined text-[28px]" style={{ color: tool.color }}>{tool.icon}</span>
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-medium text-sm truncate">{tool.name}</h3>
              <span className={`inline-block mt-1 px-1.5 py-0.5 text-[10px] font-medium rounded-full ${s.cls}`}>{s.label}</span>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => { toggleOrbitalPin(pin); setPinned(isOrbitalPinned(href)); }}
            className={`shrink-0 rounded p-1 transition-colors ${pinned ? "text-primary bg-primary/10" : "text-text-muted hover:text-primary hover:bg-black/5 dark:hover:bg-white/5"}`}
            title={pinned ? "Unpin from quick nav" : "Pin to quick nav"}
            aria-label={pinned ? `Unpin ${tool.name}` : `Pin ${tool.name}`}
            aria-pressed={pinned}
          >
            {pinned ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2Z" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="m14 12 2 2v2h-3.2v6h-1.6v-6H6v-2l2-2V4H7V2h7.2l2 2H16v2h-2v6Zm-4.8 2h5.6l-1.2-1.2V4H9.2v8.8L8 14l1.2 0Z" opacity=".9"/>
                <path d="M3.28 2 2 3.27 20.73 22 22 20.73 3.28 2Z" />
              </svg>
            )}
          </button>
          <Link href={href} className="shrink-0 text-text-muted hover:text-primary" aria-label={`Open ${tool.name}`}>
            <span className="material-symbols-outlined text-[18px]">chevron_right</span>
          </Link>
        </div>
      </div>
    </Card>
  );
}
