import React from "react";

const SECTION_HEADING_REGEX =
  /\b(ABOUT THE ROLE|ABOUT YOU|ABOUT US|ABOUT THE TEAM|THE ROLE|THE OPPORTUNITY|RESPONSIBILITIES|WHAT YOU['’]LL DO|WHAT YOU WILL DO|REQUIREMENTS|QUALIFICATIONS|MINIMUM QUALIFICATIONS|PREFERRED QUALIFICATIONS|NICE TO HAVE|BENEFITS|COMPENSATION|APPLICATION INFORMATION|WHO YOU ARE|KEY RESPONSIBILITIES|EXPERIENCE|SKILLS)\s*:/gi;

function renderTextWithLinks(text: string): React.ReactNode[] {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return parts.map((part, i) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-600 underline hover:text-indigo-800 break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export function FormattedJobDescription({ text }: { text?: string | null }) {
  const raw = String(text || "").trim();
  if (!raw || /availableJobTitleOptions|location-dropdown-new-look-input|x-on:keydown|x-ref=/i.test(raw)) return null;

  // Normalize inline headers and inline " - " bullet lists into structured newlines
  const normalized = raw
    .replace(/\r\n/g, "\n")
    .replace(SECTION_HEADING_REGEX, "\n\n### $1\n")
    .replace(/\s+-\s+(?=[A-Z0-9$])/g, "\n• ")
    .replace(/\s+•\s+/g, "\n• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const blocks: Array<{ type: "heading" | "bullets" | "paragraph"; items: string[] }> = [];

  for (const line of lines) {
    if (line.startsWith("### ")) {
      blocks.push({ type: "heading", items: [line.replace(/^###\s+/, "").trim()] });
    } else if (/^[•\-*]\s+/.test(line)) {
      const cleaned = line.replace(/^[•\-*]\s+/, "").trim();
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "bullets") {
        prev.items.push(cleaned);
      } else {
        blocks.push({ type: "bullets", items: [cleaned] });
      }
    } else {
      blocks.push({ type: "paragraph", items: [line] });
    }
  }

  return (
    <div className="space-y-3 text-sm leading-relaxed text-slate-700">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          return (
            <h4
              key={idx}
              className="pt-2 text-xs font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-200/80 pb-1"
            >
              {block.items[0]}
            </h4>
          );
        }
        if (block.type === "bullets") {
          return (
            <ul key={idx} className="list-disc pl-5 space-y-1.5 text-slate-700">
              {block.items.map((item, bIdx) => (
                <li key={bIdx}>{renderTextWithLinks(item)}</li>
              ))}
            </ul>
          );
        }
        return <p key={idx}>{renderTextWithLinks(block.items[0])}</p>;
      })}
    </div>
  );
}
