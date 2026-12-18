import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FEATURED_RECOMMENDATIONS,
  FEATURED_REPOS,
  getSkillRoots,
} from "../../open-sse/skills/skillRouterRegistry.js";
import {
  getStrixPayload,
  STRIX_BUG_BOUNTY_WORKFLOW,
} from "../../open-sse/penetration/strixPayloads.js";

describe("skill router registry — core combo", () => {
  it("leads with the core-3 combo: frontend-design, hallmark, impeccable", () => {
    const core = FEATURED_RECOMMENDATIONS[0];
    expect(core.id).toBe("core-3-design");
    expect(core.skillIds).toEqual(["frontend-design", "hallmark", "impeccable"]);
  });

  it("workflow describes the build → audit → polish order, one step per skill", () => {
    const core = FEATURED_RECOMMENDATIONS[0];
    expect(core.workflow).toHaveLength(3);
    core.skillIds.forEach((id, i) => {
      expect(core.workflow[i]).toContain(id);
    });
    expect(core.blurb).toContain("frontend-design builds");
    expect(core.blurb).toContain("hallmark audits");
    expect(core.blurb).toContain("impeccable polishes");
  });

  it("each core skill maps to a featured repo with a use-when blurb", () => {
    const byId = new Map(FEATURED_REPOS.map((r) => [r.id, r]));
    expect(byId.get("frontend-design")?.repo).toBe("anthropics/skills");
    expect(byId.get("frontend-design")?.blurb).toContain("Use FIRST");
    expect(byId.get("hallmark")?.repo).toBe("Nutlope/hallmark");
    expect(byId.get("hallmark")?.blurb).toContain("Use AFTER");
    expect(byId.get("impeccable")?.repo).toBe("pbakaus/impeccable");
    expect(byId.get("impeccable")?.blurb).toContain("Use LAST");
    for (const id of FEATURED_RECOMMENDATIONS[0].skillIds) {
      expect(byId.get(id)?.url).toMatch(/^https:\/\/github\.com\//);
    }
  });

  it("scanned roots all exist on disk (detection is folder-based)", () => {
    const roots = getSkillRoots();
    expect(roots.length).toBeGreaterThan(0);
    for (const root of roots) expect(existsSync(root)).toBe(true);
  });

  it("bug-bounty workflow resolves against the shipped strix-payloads files", () => {
    expect(STRIX_BUG_BOUNTY_WORKFLOW[0]).toContain("web-app-penetration-testing");
    expect(STRIX_BUG_BOUNTY_WORKFLOW.slice(-2)).toEqual([
      "strix:top-level:proof_of_concept",
      "strix:top-level:cvss_scoring",
    ]);
    for (const id of STRIX_BUG_BOUNTY_WORKFLOW) {
      const row = getStrixPayload(id);
      expect(row, id).not.toBeNull();
      expect(row.text.length).toBeGreaterThan(0);
    }
  });

  it("every recommendation has a non-empty blurb and unique skill ids", () => {
    for (const rec of FEATURED_RECOMMENDATIONS) {
      expect(rec.blurb?.trim().length).toBeGreaterThan(0);
      expect(rec.skillIds.length).toBeGreaterThan(0);
      expect(new Set(rec.skillIds).size).toBe(rec.skillIds.length);
    }
  });
});
