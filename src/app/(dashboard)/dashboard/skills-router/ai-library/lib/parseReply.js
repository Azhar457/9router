// Parse a model reply into either action results or a plain chat message.
//
// Models often stop mid-array at max_tokens. Parse what is complete instead of
// dropping the whole answer: try full JSON, then salvage whole {...} objects.
// A lone {"type":"message","text":...} is a normal chat reply, not an action.
export function parseReply(text) {
  const out = [];
  // Salvage every complete flat {...} object, in order, skipping duplicates.
  // Models often repeat/garble tokens; anything still parseable is kept.
  for (const chunk of text.match(/\{[^{}]*\}/g) || []) {
    try {
      const o = JSON.parse(chunk);
      if (o && typeof o === "object" && o.type) out.push(o);
    } catch {}
  }
  if (out.length) {
    const seen = new Set();
    const uniq = out.filter((o) => {
      const k = JSON.stringify(o);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const arr = text.match(/\[[\s\S]*/);
    if (arr) {
      try {
        const v = JSON.parse(arr[0]);
        if (Array.isArray(v) && v.length) {
          const messages = v.filter((o) => o?.type === "message" && typeof o.text === "string");
          const actions = v.filter((o) => o?.type !== "message");
          if (actions.length) return { results: actions, message: messages[0]?.text || null };
          return { results: v };
        }
      } catch {}
    }
    const messages = out.filter((o) => o.type === "message" && typeof o.text === "string");
    const actions = out.filter((o) => o.type !== "message");
    if (actions.length) return { results: actions, message: messages[0]?.text || null };
    if (messages.length) return { message: messages[0].text };
    return { results: uniq };
  }
  const obj = text.match(/\{[\s\S]*\}/);
  if (obj) {
    try {
      const o = JSON.parse(obj[0]);
      if (o?.type === "message" && typeof o.text === "string") return { message: o.text };
    } catch {}
  }
  // Text wrapped around a JSON array/object (e.g. prose before/after): try the
  // longest bracketed slice before giving up.
  const bracketed = text.match(/\[[\s\S]*\]/) || text.match(/\{[\s\S]*\}/);
  if (bracketed) {
    try {
      const v = JSON.parse(bracketed[0]);
      if (Array.isArray(v) && v.length) return { results: v };
      if (v?.type === "message" && typeof v.text === "string") return { message: v.text };
    } catch {}
  }
  return { message: text };
}

export default parseReply;
