"use client";

import React, { useState } from "react";
import { Nav } from "@/components/Nav";
import { AFFILIATE_COURSES, AffiliateCourse } from "@/lib/affiliateCourses";

const TRACKS: Array<"All" | AffiliateCourse["track"]> = [
  "All",
  "Data & Analytics",
  "Data Engineering",
  "AI & ML",
  "Software & Cloud",
  "Product",
];

export default function CoursesPage() {
  const [activeTrack, setActiveTrack] = useState<"All" | AffiliateCourse["track"]>("All");

  const visible =
    activeTrack === "All"
      ? AFFILIATE_COURSES
      : AFFILIATE_COURSES.filter((c) => c.track === activeTrack);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Nav active="/courses" />
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-indigo-600 font-bold">
              CareerAI Upskilling Hub
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight mt-1">
              Recommended Courses &amp; Certifications
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Close high-value skill gaps in SQL, Snowflake, Spark, Cloud, and AI to boost your ATS match score.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
          <strong>Affiliate Disclosure:</strong> CareerAI may earn a commission when you enroll through partner links below, at no extra cost to you.
        </div>

        <div className="flex flex-wrap gap-2">
          {TRACKS.map((track) => (
            <button
              key={track}
              type="button"
              onClick={() => setActiveTrack(track)}
              className={
                activeTrack === track
                  ? "rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
                  : "rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              }
            >
              {track}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visible.map((course) => (
            <div
              key={course.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between gap-4 hover:border-indigo-300 transition"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 font-bold text-indigo-700">
                    {course.provider}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500">{course.level}</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 leading-snug">{course.title}</h2>
                <div className="text-xs text-slate-500">
                  {course.track} &middot; {course.duration}
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {course.keywords.slice(0, 4).map((kw) => (
                    <span
                      key={kw}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 uppercase"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700">{course.priceLabel}</span>
                <a
                  href={`/api/out/course?id=${encodeURIComponent(course.id)}&src=courses_hub`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition"
                >
                  Explore Course &rarr;
                </a>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
