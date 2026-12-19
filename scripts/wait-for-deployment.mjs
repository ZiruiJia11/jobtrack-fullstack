// Waits until the live site reports the commit that was just deployed, so the
// checks that follow never test the previous version by mistake.
const base = process.env.JOBTRACK_BASE_URL;
const expected = process.env.EXPECTED_COMMIT;
if (!base || !expected) throw new Error("Set JOBTRACK_BASE_URL and EXPECTED_COMMIT.");

const deadline = Date.now() + (Number(process.env.WAIT_SECONDS) || 180) * 1_000;
let seen = "nothing";
while (true) {
  try {
    const response = await fetch(`${base}/api/version`, { signal: AbortSignal.timeout(10_000) });
    seen = response.ok ? String((await response.json()).commit) : `HTTP ${response.status}`;
  } catch (error) {
    seen = error.message;
  }
  if (seen === expected) break;
  if (Date.now() > deadline) {
    throw new Error(`Expected ${expected} to be live, but the site reports: ${seen}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 5_000));
}
console.log(`${expected} is live`);
