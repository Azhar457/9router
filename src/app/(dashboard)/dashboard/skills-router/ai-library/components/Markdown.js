"use client";

import { useEffect, useState } from "react";

// Assistant chat is markdown. Model output is untrusted, so sanitize before it
// reaches the DOM. Imports stay dynamic (client-only), same as ChangelogModal.
let mdReady = null;
function toMarkdownHtml(text) {
  if (!mdReady) {
    mdReady = Promise.all([import("marked"), import("dompurify")]).then(
      ([{ marked }, { default: DOMPurify }]) => {
        marked.setOptions({ gfm: true, breaks: true });
        return (src) => DOMPurify.sanitize(marked.parse(src));
      }
    );
  }
  return mdReady.then((render) => render(text));
}

export default function Markdown({ text }) {
  const [html, setHtml] = useState("");
  useEffect(() => {
    let live = true;
    toMarkdownHtml(text)
      .then((h) => live && setHtml(h))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [text]);
  if (!html) return <span className="whitespace-pre-wrap">{text}</span>;
  return (
    <div
      className="[&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border-subtle [&_blockquote]:pl-2 [&_blockquote]:text-text-muted [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_h1]:mb-1 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mb-1 [&_h2]:text-sm [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1 [&_pre]:my-1 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-surface-2 [&_pre]:p-2 [&_strong]:font-semibold [&_table]:text-[12px] [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-4"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
