import { describe, it, expect } from "vitest";
import { parseRepoSlug } from "../../src/shared/utils/skillRepoSlug.js";

describe("parseRepoSlug", () => {
  it("parses owner/name", () => {
    expect(parseRepoSlug("feitangyuan/onetake")).toEqual({
      owner: "feitangyuan",
      name: "onetake",
      repo: "feitangyuan/onetake",
    });
  });

  it("parses a GitHub URL and strips .git", () => {
    expect(parseRepoSlug("https://github.com/pyang5166/gbro-collage-broll.git")).toEqual({
      owner: "pyang5166",
      name: "gbro-collage-broll",
      repo: "pyang5166/gbro-collage-broll",
    });
  });

  it("rejects traversal and malformed slugs", () => {
    expect(parseRepoSlug("../etc/passwd")).toBeNull();
    expect(parseRepoSlug("https://github.com/.hidden/repo")).toBeNull();
    expect(parseRepoSlug("noseparator")).toBeNull();
    expect(parseRepoSlug("")).toBeNull();
    expect(parseRepoSlug(undefined)).toBeNull();
  });
});