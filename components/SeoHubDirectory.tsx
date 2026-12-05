import Link from "next/link";

const ROLE_LINKS = [
  { href: "/roles/data-analyst", label: "Data Analyst Jobs" },
  { href: "/roles/senior-data-analyst", label: "Senior Data Analyst Jobs" },
  { href: "/roles/data-engineer", label: "Data Engineer Jobs" },
  { href: "/roles/software-engineer", label: "Software Engineer Jobs" },
  { href: "/roles/product-manager", label: "Product Manager Jobs" },
];

const LOCATION_LINKS = [
  { href: "/locations/remote", label: "Remote Jobs" },
  { href: "/locations/virginia", label: "Virginia Jobs" },
  { href: "/locations/washington-dc", label: "Washington, DC Jobs" },
  { href: "/locations/texas", label: "Texas Jobs" },
  { href: "/locations/california", label: "California Jobs" },
];

const COMPANY_LINKS = [
  { href: "/companies/spacex", label: "SpaceX Careers" },
  { href: "/companies/performance-food-group", label: "Performance Food Group Careers" },
  { href: "/companies/databricks", label: "Databricks Careers" },
  { href: "/companies/openai", label: "OpenAI Careers" },
  { href: "/companies/stripe", label: "Stripe Careers" },
];

const SPECIALTY_LINKS = [
  { href: "/visa/h1b-sponsorship", label: "H1B Sponsorship Jobs" },
  { href: "/visa/green-card", label: "Green Card & Citizen Jobs" },
  { href: "/salaries/data-analyst", label: "Data Analyst Salaries" },
  { href: "/skills/sql", label: "SQL Jobs" },
  { href: "/guides/verified-job-market-report", label: "Verified Job Market Report" },
];

export function SeoHubDirectory() {
  return (
    <section
      aria-label="Popular Job Hubs"
      className="rounded-2xl border border-slate-200/80 bg-white/80 p-5 sm:p-6 mb-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Explore Verified Career Hubs
        </h2>
        <Link
          href="/search"
          className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
        >
          Browse All Verified Roles →
        </Link>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-xs">
        <div className="space-y-2">
          <div className="font-bold text-slate-800">Top Roles</div>
          <ul className="space-y-1.5 text-slate-600">
            {ROLE_LINKS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="hover:text-indigo-600 transition-colors">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <div className="font-bold text-slate-800">Top Locations</div>
          <ul className="space-y-1.5 text-slate-600">
            {LOCATION_LINKS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="hover:text-indigo-600 transition-colors">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <div className="font-bold text-slate-800">Top Companies</div>
          <ul className="space-y-1.5 text-slate-600">
            {COMPANY_LINKS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="hover:text-indigo-600 transition-colors">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <div className="font-bold text-slate-800">Visa, Pay &amp; Skills</div>
          <ul className="space-y-1.5 text-slate-600">
            {SPECIALTY_LINKS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="hover:text-indigo-600 transition-colors">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
