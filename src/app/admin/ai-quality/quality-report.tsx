"use client";

import { createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

import type { Quality } from "@/lib/assistant/quality";
import styles from "./quality.module.css";

type Item = Quality["recentQuestions"][number];
type SupabaseConfig = { url: string; anonKey: string };

/** Signs the request with the session that app.js saved on this device. */
async function loadQuality({ url, anonKey }: SupabaseConfig): Promise<Quality> {
  const { data } = await createClient(url, anonKey).auth.getSession();
  if (!data.session) throw new Error("Sign in to JobTrack first, then reload this page.");
  const response = await fetch("/api/admin/ai-quality", { headers: { Authorization: `Bearer ${data.session.access_token}` } });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error);
  return payload;
}

export function QualityReport({ supabase }: { supabase: SupabaseConfig }) {
  const { url, anonKey } = supabase;
  const [quality, setQuality] = useState<Quality | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    loadQuality({ url, anonKey }).then(setQuality, (reason: Error) => setError(reason.message));
  }, [url, anonKey]);

  return (
    <main className={styles.page}>
      {/* A full page load: app.js cannot start from a client-side navigation. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/">Back to JobTrack</a>
      <h1>AI quality</h1>
      {error ? <p role="alert">{error}</p> : null}
      {!quality && !error ? <p>Loading…</p> : null}
      {quality ? <Report quality={quality} /> : null}
    </main>
  );
}

function Report({ quality }: { quality: Quality }) {
  const { totals, jdGrounding } = quality;
  const figures = [
    ["Requests", totals.requests],
    ["Errors", totals.errors],
    ["Thumbs up", totals.thumbsUp],
    ["Thumbs down", totals.thumbsDown],
    ["Average time", `${(totals.averageLatencyMs / 1000).toFixed(1)} s`],
    ["Estimated cost", `US$${totals.estimatedCostUsd.toFixed(3)}`],
    [
      "JD quotes that failed the check",
      jdGrounding.checked ? `${((100 * jdGrounding.failed) / jdGrounding.checked).toFixed(1)}% (${jdGrounding.failed}/${jdGrounding.checked})` : "No data",
    ],
  ];
  return (
    <>
      <p className="muted">Last {quality.windowDays} days, up to 1,000 requests, all users. Users are not identified.</p>
      <dl className={styles.figures}>
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <h2>Thumbs down</h2>
      <Items items={quality.thumbsDown} empty="No thumbs-down ratings." />
      <h2>Recent questions</h2>
      <Items items={quality.recentQuestions} empty="No questions yet." />

      <h2>Tool calls</h2>
      {quality.toolCalls.length ? (
        <Table head={["Tool", "Calls"]} rows={quality.toolCalls.map(({ name, count }) => [name, count])} />
      ) : (
        <p>No tool calls yet.</p>
      )}

      <h2>Latest evaluation</h2>
      <p className="muted">
        Run on {quality.eval.run.date} with {quality.eval.run.model}, on synthetic data. Details are in eval/report.md.
      </p>
      <Table
        head={["Metric", "Baseline", "Final"]}
        rows={Object.entries(quality.eval.summary.final).map(([metric, value]) => [
          metric,
          (quality.eval.summary.baseline as Record<string, string>)[metric],
          value,
        ])}
      />
    </>
  );
}

function Items({ items, empty }: { items: Item[]; empty: string }) {
  if (!items.length) return <p>{empty}</p>;
  const rating = (value: Item["rating"]) => (value === 1 ? "Up" : value === -1 ? "Down" : "");
  return (
    <Table
      head={["Time", "Question", "Outcome", "Rating", "Comment"]}
      rows={items.map((item) => [
        new Date(item.createdAt).toLocaleString("en-NZ", { dateStyle: "short", timeStyle: "short" }),
        item.question || "JD Match",
        item.outcome,
        rating(item.rating),
        item.comment,
      ])}
    />
  );
}

function Table({ head, rows }: { head: string[]; rows: Array<Array<string | number | null>> }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>{head.map((label) => <th key={label}>{label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>{row.map((value, column) => <td key={column}>{value}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
