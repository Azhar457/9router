// One client path for every AI Library mutation, so disable/delete/install
// share the same endpoint choice and error handling.

async function readJson(res) {
  return res.json().catch(() => ({}));
}

export async function runSkillAction({ kind, scope = "all", ids = [], repo } = {}) {
  if (kind === "install") {
    const res = await fetch(`/api/cli-tools/skill-import?repo=${encodeURIComponent(repo)}`);
    const d = await readJson(res);
    if (!res.ok || !d.ok) throw new Error(d.error || `HTTP ${res.status}`);
    const n = d.skillsImported || 0;
    return { note: `Installed ${n} skill${n === 1 ? "" : "s"}`, data: d };
  }

  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) throw new Error("No skill id given.");

  if (kind === "delete") {
    const res = await fetch("/api/cli-tools/skill-delete", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: unique }),
    });
    const d = await readJson(res);
    if (!res.ok || d.skipped?.length) {
      throw new Error(d.skipped?.[0]?.reason || d.error || `HTTP ${res.status}`);
    }
    return { note: "Deleted", data: d };
  }

  if (kind === "toggle") {
    const url =
      scope === "global" ? "/api/cli-tools/skill-toggle-global" : "/api/cli-tools/skill-toggle";
    const body =
      scope === "global"
        ? { skillIds: unique, enabled: !!enabled }
        : { agentId: scope, skillIds: unique, enabled: !!enabled };
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await readJson(res);
    if (!res.ok || d.skipped?.length) {
      throw new Error(d.skipped?.[0]?.reason || d.error || `HTTP ${res.status}`);
    }
    return { note: enabled ? "Enabled" : "Disabled", data: d };
  }

  if (kind !== "toggle") throw new Error(`Unknown action "${kind}".`);

  const url = scope === "global" ? "/api/cli-tools/skill-toggle-global" : "/api/cli-tools/skill-toggle";
  const body =
    scope === "global"
      ? { skillIds: unique, enabled: false }
      : { agentId: scope, skillIds: unique, enabled: false };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await readJson(res);
  if (!res.ok || d.skipped?.length) {
    throw new Error(d.skipped?.[0]?.reason || d.error || `HTTP ${res.status}`);
  }
  return { note: "Disabled", data: d };
}
