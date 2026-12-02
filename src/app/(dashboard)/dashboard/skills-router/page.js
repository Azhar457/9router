import SkillsRouterTabClient from "./SkillsRouterTabClient";

// /dashboard/skills-router — the Skill Router tab entry point. Presentation
// layer only: one client component, no backend surface of its own (the skill
// index + per-skill fetch live in SkillsRouterTabClient against the existing
// /api/developer/skill-router endpoint).
export default function SkillsRouterPage() {
  return <SkillsRouterTabClient />;
}