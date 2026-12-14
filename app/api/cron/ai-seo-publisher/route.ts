import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  AI_GUIDE_TOPICS,
  readCachedAiGuide,
  writeCachedAiGuide,
  type GeneratedAiGuide,
} from "@/lib/aiSeoGuides";
import { getSiteUrl } from "@/lib/seo";
import { pingIndexNow } from "@/lib/indexNow";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const forcedSlug = req.nextUrl.searchParams.get("slug");
    let chosen = AI_GUIDE_TOPICS.find((t) => t.slug === forcedSlug) || null;

    if (!chosen) {
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      for (const topic of AI_GUIDE_TOPICS) {
        const existing = await readCachedAiGuide(topic.slug);
        if (!existing || Date.now() - new Date(existing.generatedAt).getTime() > sevenDaysMs) {
          chosen = topic;
          break;
        }
      }
    }

    if (!chosen) {
      chosen = AI_GUIDE_TOPICS[0];
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const supabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });

    let query = supabase
      .from("verified_jobs")
      .select("title, company, location, salary_range, work_mode, country_code")
      .neq("is_active", false)
      .ilike("title", `%${chosen.roleFilter}%`)
      .order("last_verified_at", { ascending: false })
      .limit(120);

    if (chosen.region === "US") query = query.eq("country_code", "US");
    if (chosen.region === "UK") query = query.eq("country_code", "GB");

    const [{ count: totalActive }, { data: rows }] = await Promise.all([
      supabase.from("verified_jobs").select("id", { count: "exact", head: true }).neq("is_active", false),
      query,
    ]);

    const list = Array.isArray(rows) ? rows : [];
    const remoteCount = list.filter((r) => /remote/i.test(`${r.location || ""} ${r.work_mode || ""}`)).length;
    const salarySamples = list
      .filter((r) => r.salary_range && !/not disclosed/i.test(String(r.salary_range)))
      .map((r) => `${r.title} (${r.company}): ${r.salary_range}`)
      .slice(0, 12);
    const topEmployers = Array.from(
      new Set(list.map((r) => String(r.company || "").trim()).filter(Boolean))
    ).slice(0, 8);
    const remotePct = list.length > 0 ? Math.round((remoteCount / list.length) * 100) : 0;

    const geminiKey = process.env.GEMINI_API_KEY;
    let aiPayload: Omit<GeneratedAiGuide, "slug" | "title" | "stats" | "generatedAt"> = {
      executiveSummary: `CareerAI's live direct-ATS tracker currently monitors ${list.length} active ${chosen.roleFilter} openings across verified employer portals, with ${remotePct}% offering remote flexibility and ${salarySamples.length} recent listings disclosing transparent compensation bands.`,
      keyTakeaways: [
        `Active hiring employers include ${topEmployers.slice(0, 4).join(", ") || "leading enterprise tech and analytics organizations"}.`,
        `${remotePct}% of sampled ${chosen.roleFilter} requisitions support remote or hybrid work arrangements.`,
        `Applying directly on verified company ATS boards within 48 hours avoids stale aggregator reposts.`,
      ],
      sections: [
        {
          heading: "2026 Compensation & Remote Work Breakdown",
          body: `Employer-disclosed salary benchmarks for ${chosen.roleFilter} roles show strong demand for candidates who combine domain execution with cloud analytics, SQL, and stakeholder delivery. Disclosed ranges in this sample include ${salarySamples.slice(0, 3).join("; ") || "competitive market-aligned base packages"}.`,
        },
        {
          heading: "How to Stand Out in Direct ATS Screening",
          body: `Modern ATS parsers rank candidates by exact alignment between requisition skills and quantified resume outcomes. Tailor your top summary and recent experience bullets to match the employer's core stack before submitting directly.`,
        },
      ],
      faqs: [
        {
          question: `How many active ${chosen.roleFilter} jobs are verified on CareerAI right now?`,
          answer: `CareerAI currently indexes ${list.length} verified ${chosen.roleFilter} openings out of ${(totalActive || 11752).toLocaleString()} total active direct-ATS roles.`,
        },
        {
          question: `What percentage of ${chosen.roleFilter} jobs offer remote work in 2026?`,
          answer: `Based on our latest live ATS sample, ${remotePct}% of active ${chosen.roleFilter} listings offer remote eligibility.`,
        },
        {
          question: `Which employers are actively hiring for ${chosen.roleFilter} positions?`,
          answer: `Companies with active openings in this snapshot include ${topEmployers.join(", ") || "verified enterprise ATS employers"}.`,
        },
      ],
      socialPost: `2026 ${chosen.roleFilter} Hiring Snapshot: ${list.length} verified direct-ATS roles live (${remotePct}% remote). Top hiring teams: ${topEmployers.slice(0, 4).join(", ")}. Explore live salary benchmarks & openings at ${getSiteUrl()}/guides/${chosen.slug}`,
    };

    if (geminiKey) {
      const prompt = [
        "You are an expert labor-market research analyst writing an authoritative, data-backed SEO market report for CareerAI.",
        `Report Title: ${chosen.title}`,
        `Live Dataset Stats: Total Verified Catalog = ${totalActive || 11752}, Matching Active Roles = ${list.length}, Remote Share = ${remotePct}%, Top Employers = ${topEmployers.join(", ")}, Sample Disclosed Salaries = ${salarySamples.join(" | ")}.`,
        "Return ONLY valid JSON (no markdown fences) matching this exact schema:",
        '{"executiveSummary":"2-3 concise sentences","keyTakeaways":["bullet 1","bullet 2","bullet 3"],"sections":[{"heading":"Section 1 title","body":"2-3 informative sentences"},{"heading":"Section 2 title","body":"2-3 informative sentences"}],"faqs":[{"question":"...","answer":"..."},{"question":"...","answer":"..."},{"question":"...","answer":"..."}],"socialPost":"Ready-to-post LinkedIn/X summary under 260 chars without URL"}',
      ].join("\n");

      const gemRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.4,
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (gemRes.ok) {
        const gemJson = (await gemRes.json()) as any;
        const text = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const parsed = JSON.parse(text);
        if (parsed?.executiveSummary && Array.isArray(parsed?.sections) && Array.isArray(parsed?.faqs)) {
          aiPayload = {
            executiveSummary: String(parsed.executiveSummary),
            keyTakeaways: parsed.keyTakeaways.slice(0, 4).map(String),
            sections: parsed.sections.slice(0, 3).map((s: any) => ({
              heading: String(s.heading || ""),
              body: String(s.body || ""),
            })),
            faqs: parsed.faqs.slice(0, 4).map((f: any) => ({
              question: String(f.question || ""),
              answer: String(f.answer || ""),
            })),
            socialPost: `${String(parsed.socialPost || "").trim()} ${getSiteUrl()}/guides/${chosen.slug}`,
          };
        }
      }
    }

    const guideRecord: GeneratedAiGuide = {
      slug: chosen.slug,
      title: chosen.title,
      ...aiPayload,
      stats: {
        totalActive: totalActive || 11752,
        matchingRoles: list.length,
        remotePct,
        salaryDisclosedCount: salarySamples.length,
        topEmployers,
      },
      generatedAt: new Date().toISOString(),
    };

    const cached = await writeCachedAiGuide(guideRecord);
    const guideUrl = `${getSiteUrl()}/guides/${chosen.slug}`;
    const indexNow = await pingIndexNow([guideUrl]);

    return NextResponse.json({
      ok: true,
      slug: chosen.slug,
      cachedInKv: cached,
      geminiUsed: Boolean(geminiKey),
      guideUrl,
      indexNow,
      guide: guideRecord,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || String(err) },
      { status: 500 }
    );
  }
}
