import fixture from "../../public/demo-fixture.json";

export const DEMO_CV_NAME = "Alex-Taylor-Demo-CV.txt";
export const DEMO_CV_TEXT = fixture.profile;

// The first job carries the CV attachment and the fixed sample report.
export const DEMO_CV_JOB_ID = fixture.jobs[0].id;

const REACHED_SCREENING = ["Screening", "Interview", "Take-home", "Final", "Offer"];
const REACHED_INTERVIEW = ["Interview", "Take-home", "Final", "Offer"];

/** Today's calendar date in New Zealand, moved by a number of days. */
function nzDate(now: Date, days: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(now);
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The fictional applications, with every date relative to `now`. */
export function demoApplications(now: Date, cvStoragePath: string) {
  return fixture.jobs.map(({ daysAgo, followUpIn, ...job }) => {
    const ago = (days: number) => nzDate(now, -Math.max(1, days));
    const appliedDate = job.status === "Saved" ? "" : ago(daysAgo);
    const screenDate = REACHED_SCREENING.includes(job.status) ? ago(daysAgo - 3) : "";
    const interviewDate = REACHED_INTERVIEW.includes(job.status) ? ago(daysAgo - 6) : "";
    const finalDate = job.status === "Final" ? ago(daysAgo - 9) : "";
    const decisionDate = ["Offer", "Rejected"].includes(job.status) ? ago(1) : "";

    const statusHistory = [
      { status: "Saved", date: job.status === "Saved" ? ago(daysAgo) : "" },
      { status: "Applied", date: appliedDate },
      { status: "Screening", date: screenDate },
      { status: job.status === "Take-home" ? "Take-home" : "Interview", date: interviewDate },
      { status: "Final", date: finalDate },
      { status: job.status, date: decisionDate },
      { status: "No Response", date: job.status === "No Response" ? ago(daysAgo - 30) : "" },
    ].filter((entry) => entry.date);

    return {
      ...job,
      link: `https://example.com/careers/${job.id}`,
      jobType: "Full-time",
      appliedDate,
      followUpDate: followUpIn === null ? "" : nzDate(now, followUpIn),
      screenDate,
      interviewDate,
      finalDate,
      decisionDate,
      statusHistory,
      coverLetter: `Fictional cover letter: I am interested in the ${job.role} role at ${job.company}. My project experience includes TypeScript, React, REST APIs and PostgreSQL. I would welcome the chance to discuss my relevant work and learning areas.`,
      notes: "SHOWCASE: Fictional application for the shared demo account. Not a real vacancy or application.",
      ...(job.id === DEMO_CV_JOB_ID
        ? {
            cvFileName: DEMO_CV_NAME,
            cvFileType: "text/plain",
            cvFileSize: Buffer.byteLength(DEMO_CV_TEXT),
            cvStoragePath,
          }
        : {}),
      updatedAt: now.toISOString(),
    };
  });
}
