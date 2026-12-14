// Strict `owner/name` slug from a bare slug or a GitHub URL. Returns
// { owner, name, repo } or null when the value isn't a safe repo reference.
// No leading dot on either segment, so a crafted value can never climb out of
// the skills root.
const SLUG_RE = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/;

export function parseRepoSlug(raw) {
  let s = String(raw || "").trim();
  const fromUrl = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+)/i.exec(s);
  if (fromUrl) s = `${fromUrl[1]}/${fromUrl[2].replace(/\.git$/, "")}`;
  if (!SLUG_RE.test(s)) return null;
  const [owner, name] = s.split("/");
  if (name === "." || name === ".." || owner.startsWith(".")) return null;
  return { owner, name, repo: `${owner}/${name}` };
}