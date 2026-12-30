import React from "react";

const SECTION_HEADINGS = [
  "Position Summary",
  "Position Responsibilities",
  "Job Summary",
  "Job Description",
  "About the Role",
  "About You",
  "About Us",
  "About the Team",
  "The Role",
  "The Opportunity",
  "Overview",
  "Responsibilities",
  "Essential Duties and Responsibilities",
  "Key Responsibilities",
  "What You'll Do",
  "What You Will Do",
  "Requirements",
  "Qualifications",
  "Minimum Qualifications",
  "Required Qualifications",
  "Preferred Qualifications",
  "Education and Experience",
  "Nice to Have",
  "Compensation",
  "Benefits",
  "Total Rewards",
  "Physical Demands",
  "Work Environment",
  "Company Description",
  "Additional Information",
  "EEO Statement",
    "The Team",
  "Responsibilities and Impact",
  "Compensation and Benefits",
  "Compensation & Benefits",
  "What We Offer",
  "Qualifications & Requirements",
  "Key Qualifications",
  "Preferred Skills",
  "Why Join Us",
  "How to Apply",
  "Location Details",
"Equal Opportunity Employer",
];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const INLINE_HEADING_REGEX = new RegExp(
  "(?:^|[.!?\\n]+\\s+|(?<=\\s{2,}))(" +
    SECTION_HEADINGS.map(escapeRegExp).join("|") +
    ")(?:\\s*\\([^)]*\\))?(?::|\\s+(?=[A-Z0-9$]))",
  "g"
);

const ACTION_BULLET_STARTERS =
  /^(Provide|Respond|Prepare|Perform|Develop|Support|Transform|Maintain|Partner|Work|Extract|Utilize|Identify|Build|Lead|Manage|Create|Design|Analyze|Collaborate|Ensure|Drive|Execute|Monitor|Evaluate|Deliver|Own|Bachelor['’]s|Master['’]s|Relevant experience|Advanced |Strong |Practical|Working knowledge|Experience |Demonstrated |Ability to|Proficiency |Knowledge of|Familiarity with|Competitive pay|Growth opportunities|Safe and inclusive)/;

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
          className="text-[#4338CA] underline hover:text-indigo-800 break-all"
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
  if (!raw || /availableJobTitleOptions|location-dropdown-new-look-input|x-on:keydown|x-ref=/i.test(raw)) {
    return null;
  }

  const cleanedRaw = raw
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0|&#xa0;|&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s*[\[\]]\s*/g, " ")
    .replace(/\s+([,;:.!?])/g, "$1")
    // Unwrap hard ATS line breaks that occur mid-sentence (lowercase -> lowercase/word)
    .replace(/([a-z,;])\n(?=[a-z(])/g, "$1 ")
    .replace(/\s{2,}/g, " ")
    .replace(INLINE_HEADING_REGEX, (match, heading: string) => {
      const suffix = match.slice(match.indexOf(heading) + heading.length);
      const parenMatch = suffix.match(/^\s*\([^)]*\)/);
      const fullHeading = parenMatch ? `${heading}${parenMatch[0]}` : heading;
      return `\n\n### ${fullHeading}\n`;
    })
    .replace(/\s+[-–•▪●]\s+(?=[A-Z0-9$])/g, "\n• ")
    .replace(/\s+•\s+/g, "\n• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const lines = cleanedRaw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, idx, arr) => {
      if (idx === arr.length - 1 && /^[A-Za-z]{1,6}$/.test(l)) {
        return "";
      }
      return l;
    })
    .filter(Boolean);

  const blocks: Array<{ type: "heading" | "bullets" | "paragraph"; items: string[] }> = [];
  let currentSection = "";

  for (const line of lines) {
    if (line.startsWith("### ")) {
      currentSection = line.replace(/^###\s+/, "").replace(/:$/, "").trim();
      blocks.push({ type: "heading", items: [currentSection] });
      continue;
    }

    if (/^[•\-*▪●]\s+/.test(line)) {
      const cleaned = line.replace(/^[•\-*▪●]\s+/, "").trim();
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "bullets") {
        prev.items.push(cleaned);
      } else {
        blocks.push({ type: "bullets", items: [cleaned] });
      }
      continue;
    }

    const sentences = line.match(/[^.!?]+[.!?]+(?:\s+|$)/g) || [line];
    const isListSection = /responsibilities|qualifications|requirements|benefits|skills|what you/i.test(currentSection);

    if (isListSection && sentences.length >= 2) {
      for (const s of sentences) {
        const trimmed = s.trim();
        if (!trimmed) continue;
        if (ACTION_BULLET_STARTERS.test(trimmed) || trimmed.length <= 220) {
          const prev = blocks[blocks.length - 1];
          if (prev && prev.type === "bullets") {
            prev.items.push(trimmed);
          } else {
            blocks.push({ type: "bullets", items: [trimmed] });
          }
        } else {
          blocks.push({ type: "paragraph", items: [trimmed] });
        }
      }
    } else if (sentences.length > 3) {
      for (let i = 0; i < sentences.length; i += 2) {
        const chunk = sentences.slice(i, i + 2).join(" ").trim();
        if (chunk) blocks.push({ type: "paragraph", items: [chunk] });
      }
    } else {
      blocks.push({ type: "paragraph", items: [line] });
    }
  }

  return (
    <div className="space-y-4 text-[15px] leading-7 text-slate-700">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          return (
            <h3
              key={idx}
              className="pt-3 first:pt-0 text-xs font-extrabold uppercase tracking-wider text-[#0B132B] border-b border-slate-200 pb-1.5"
            >
              {block.items[0]}
            </h3>
          );
        }
        if (block.type === "bullets") {
          return (
            <ul key={idx} className="list-disc pl-5 space-y-2 text-slate-700 marker:text-[#4338CA]">
              {block.items.map((item, bIdx) => (
                <li key={bIdx} className="leading-relaxed">
                  {renderTextWithLinks(item)}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={idx} className="leading-7 text-slate-700">
            {renderTextWithLinks(block.items[0])}
          </p>
        );
      })}
    </div>
  );
}
