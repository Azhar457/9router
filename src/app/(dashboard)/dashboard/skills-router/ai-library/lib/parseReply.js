// Parse a model reply into either action results or a plain chat message.
//
// Models often stop mid-array at max_tokens. Parse what is complete instead of
// dropping the whole answer: try full JSON, then salvage whole {...} objects.
// A lone {"type":"message","text":...} is a normal chat reply, not an action.
export function parseReply(text) {
  const arr = text.match(/\[[\s\S]*/);
  if (arr) {
    try {
      const v = JSON.parse(arr[0]);
      if (Array.isArray(v)) return { results: v };
    } catch {}
    const out = [];
    for (const chunk of arr[0].match(/\{[^{}]*\}/g) || []) {
      try {
        out.push(JSON.parse(chunk));
      } catch {}
    }
    if (out.length) return { results: out };
  }
  const obj = text.match(/\{[\s\S]*\}/);
  if (obj) {
    try {
      const o = JSON.parse(obj[0]);
      if (o?.type === "message" && typeof o.text === "string") return { message: o.text };
    } catch {}
  }
  return {};
}

export default parseReply;
