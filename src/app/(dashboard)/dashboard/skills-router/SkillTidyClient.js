"use client";

import { useCallback, useEffect, useState } from "react";
import SkillLibraryTidy from "./SkillLibraryTidy";

export default function SkillTidyClient() {
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);

  // Re-read the registry on mount and after any mutation (delete/install), so
  // the skill count is scanned, never hardcoded.
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/developer/skill-router?format=json", {
        cache: "no-store",
      });
      const d = res.ok ? await res.json() : { rows: [] };
      setCatalog(Array.isArray(d?.rows) ? d.rows : []);
    } catch {
      setCatalog([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return <p className="text-sm text-text-muted">Loading skill library…</p>;
  }

  if (catalog.length === 0) {
    return <p className="text-sm text-text-muted">No skills found.</p>;
  }

  return <SkillLibraryTidy catalog={catalog} onRefresh={load} />;
}
