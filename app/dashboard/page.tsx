import React from "react";
import EnterpriseJobsDashboard, { JobRecord } from "@/components/EnterpriseJobsDashboard";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const initialJobs: JobRecord[] = [];
  return <EnterpriseJobsDashboard initialJobs={initialJobs} />;
}
