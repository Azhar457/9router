import Link from "next/link";
import SkillTidyClient from "../SkillTidyClient";

export default function SkillTidyPage() {
  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col gap-4 px-1 sm:px-0">
      <Link
        href="/dashboard/skills-router"
        className="inline-flex w-fit items-center gap-1 text-sm text-text-muted hover:text-primary"
      >
        <span className="material-symbols-outlined text-[18px]">arrow_back</span>
        Back to Skill Router
      </Link>

      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-text-main sm:text-2xl">AI Library</h1>
        <p className="text-sm text-text-muted">
          Ask a provider to organise your skills — dedupe, categorise, suggest combos, prune.
        </p>
      </div>

      <SkillTidyClient />
    </div>
  );
}
