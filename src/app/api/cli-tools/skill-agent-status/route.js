"use server";

import { NextResponse } from "next/server";
import { GET as claudeGet } from "../claude-settings/route";
import { GET as opencodeGet } from "../opencode-settings/route";
import { GET as hermesGet } from "../hermes-settings/route";
import { GET as piGet } from "../pi-settings/route";
import { GET as ompGet } from "../omp-settings/route";
import { listProfiles } from "../hermes-settings/hermesProfiles.js";
import fs from "fs/promises";
import path from "path";
import os from "os";

// Per-agent detail for the Skill Router's "Connected agents" panel.
//
// The router only ever needs to know three things about an agent:
//   1. is it here?            → status: connected | not-installed | guide
//   2. where do skills go?    → path + kind (symlink dir, or generated extension)
//   3. what roles does it run? → profiles / modes / subagents
// Roles matter because a skill is only useful to the agent that will actually run it:
// `hermes -p cavecrew-investigator` should not be offered builder skills, and an
// OpenCode `plan` session should not be offered implementer skills.
//
// Everything is read from disk with the same rules the cli-tools pages use, so a role
// listed here is a role the agent itself would accept.

const AGENTS = [
  { id: "opencode", label: "OpenCode", getter: opencodeGet, kind: "symlink", path: "~/.config/opencode/skills" },
  { id: "claude", label: "Claude Code", getter: claudeGet, kind: "symlink", path: "~/.claude/skills" },
  { id: "omp", label: "Oh My Pi", getter: ompGet, kind: "symlink", path: "~/.omp/agent/skills" },
  { id: "pi", label: "Pi agent", getter: piGet, kind: "extension", path: "~/.pi/agent/extensions" },
  { id: "hermes", label: "Hermes Agent", getter: hermesGet, kind: "symlink", path: "~/.hermes/skills" },
];

const readJson = async (file) => {
  try {
    return JSON.parse(await fs.readFile(file, "utf-8"));
  } catch {
    return null;
  }
};

const listMarkdownRoles = async (dir) => {
  try {
    const names = await fs.readdir(dir);
    return names.filter((n) => n.endsWith(".md")).map((n) => n.replace(/\.md$/, "")).sort();
  } catch {
    return [];
  }
};

// Hermes: every profile is a separate HERMES_HOME with its own skills dir.
const hermesRoles = async () => {
  try {
    const profiles = await listProfiles();
    return profiles.map((p) => ({
      id: p.name,
      label: p.displayName || p.name,
      command: p.command,
      model: p.model,
      isDefault: p.isDefault,
      has9Router: p.has9Router,
    }));
  } catch {
    return [];
  }
};

// OpenCode: `agent` in opencode.json holds the modes (build/plan/custom).
const opencodeRoles = async () => {
  const config = await readJson(path.join(os.homedir(), ".config", "opencode", "opencode.json"));
  const agents = config?.agent && typeof config.agent === "object" ? config.agent : null;
  const roles = agents
    ? Object.entries(agents).map(([id, value]) => ({
        id,
        label: value?.description ? String(value.description).slice(0, 60) : id,
        mode: value?.mode || null,
      }))
    : [];
  return { defaultAgent: config?.default_agent || null, roles };
};

// Claude Code: subagents live as markdown in ~/.claude/agents.
const claudeRoles = async () => {
  const roles = await listMarkdownRoles(path.join(os.homedir(), ".claude", "agents"));
  return { roles };
};

// Oh My Pi: same markdown convention under ~/.omp/agent/agents.
const ompRoles = async () => {
  const roles = await listMarkdownRoles(path.join(os.homedir(), ".omp", "agent", "agents"));
  return { roles };
};

const ROLE_READERS = {
  hermes: hermesRoles,
  opencode: opencodeRoles,
  claude: claudeRoles,
  omp: ompRoles,
  pi: async () => ({ roles: [] }),
};

export async function GET() {
  const entries = await Promise.all(
    AGENTS.map(async (agent) => {
      let status = "guide";
      let model = null;
      let baseUrl = null;
      try {
        const res = await agent.getter();
        const data = await res.json();
        if (data?.installed === false) status = "not-installed";
        else if (data?.installed === true) status = "connected";
        model = data?.activeModel || data?.model || data?.config?.model || null;
        baseUrl = data?.baseURL || data?.opencode?.baseURL || data?.model?.base_url || null;
      } catch {
        status = "guide";
      }

      let roles = [];
      try {
        roles = await ROLE_READERS[agent.id]();
      } catch {
        roles = [];
      }

      return [
        agent.id,
        {
          id: agent.id,
          label: agent.label,
          status,
          kind: agent.kind,
          path: agent.path,
          model,
          baseUrl,
          roles,
        },
      ];
    })
  );
  return NextResponse.json(Object.fromEntries(entries));
}