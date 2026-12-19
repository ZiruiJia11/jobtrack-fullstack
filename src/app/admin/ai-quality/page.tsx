import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isAssistantEnabled } from "@/lib/assistant/flag";
import { publicSupabaseConfig } from "@/lib/supabase-server";
import { QualityReport } from "./quality-report";

export const metadata: Metadata = { title: "AI quality | JobTrack", robots: { index: false } };

// The page itself holds no data. The API checks that the caller is the owner.
export default function AiQualityPage() {
  if (!isAssistantEnabled()) notFound();
  return <QualityReport supabase={publicSupabaseConfig()} />;
}
