import { notFound } from "next/navigation";
import AgentSkillDetailClient from "./AgentSkillDetailClient";

// /dashboard/skills-router/agents/[agentId] — per-agent skill slice: bulk
// enable/disable, the featured group, and combos (recommended + user-defined).
const AGENTS = ["opencode", "claude", "claude-code", "omp", "pi", "hermes"];

export default function AgentSkillDetailPage({ params }) {
  const { agentId } = params;
  if (!AGENTS.includes(agentId)) notFound();
  return <AgentSkillDetailClient agentId={agentId} />;
}