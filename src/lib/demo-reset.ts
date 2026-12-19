import { APPLICATION_FILES_BUCKET, ensureApplicationFilesBucket } from "./application-files";
import { saveUploadedCandidateProfile } from "./candidate-profile-store";
import { DEMO_EMAIL, DEMO_PASSWORD } from "./demo";
import { DEMO_CV_JOB_ID, DEMO_CV_NAME, DEMO_CV_TEXT, demoApplications } from "./demo-data";
import { getSupabaseAdmin, passwordSignsIn } from "./supabase-server";

const USERS_PER_PAGE = 1_000;

function check<T extends { error: { message: string } | null }>(step: string, result: T) {
  if (result.error) throw new Error(`Demo reset failed (${step}): ${result.error.message}`);
  return result;
}

async function findOrCreateDemoUser() {
  const { admin } = getSupabaseAdmin().auth;
  for (let page = 1; ; page += 1) {
    const { data } = check("list users", await admin.listUsers({ page, perPage: USERS_PER_PAGE }));
    const user = data.users.find((item) => item.email?.toLowerCase() === DEMO_EMAIL);
    if (user) return user.id;
    if (data.users.length < USERS_PER_PAGE) break;
  }
  const { data } = check(
    "create user",
    await admin.createUser({ email: DEMO_EMAIL, password: DEMO_PASSWORD, email_confirm: true }),
  );
  if (!data.user) throw new Error("Demo reset failed (create user)");
  return data.user.id;
}

async function removeOtherFiles(userId: string, keepPath: string) {
  const bucket = getSupabaseAdmin().storage.from(APPLICATION_FILES_BUCKET);
  const { data: folders } = check("list folders", await bucket.list(userId, { limit: 1_000 }));
  const extra: string[] = [];
  for (const folder of folders || []) {
    const prefix = `${userId}/${folder.name}`;
    const { data: files } = check("list files", await bucket.list(prefix, { limit: 1_000 }));
    extra.push(...(files || []).map((file) => `${prefix}/${file.name}`).filter((path) => path !== keepPath));
  }
  if (extra.length) check("remove files", await bucket.remove(extra));
  return extra.length;
}

/**
 * Puts the shared demo account back to its starting state. Everything is scoped
 * to the id of the account whose email is DEMO_EMAIL. Fixtures are written
 * before extras are removed, so a visitor never sees an empty workspace.
 */
export async function resetDemoAccount(now = new Date()) {
  const admin = getSupabaseAdmin();
  const userId = await findOrCreateDemoUser();

  // The credentials are public, so a visitor can change the password.
  if (!(await passwordSignsIn(DEMO_EMAIL, DEMO_PASSWORD))) {
    check("restore password", await admin.auth.admin.updateUserById(userId, { password: DEMO_PASSWORD }));
  }

  await ensureApplicationFilesBucket();
  const cvPath = `${userId}/${DEMO_CV_JOB_ID}/${DEMO_CV_NAME}`;
  const cvBytes = Buffer.from(DEMO_CV_TEXT, "utf8");
  check(
    "upload CV",
    await admin.storage.from(APPLICATION_FILES_BUCKET).upload(cvPath, cvBytes, { contentType: "text/plain", upsert: true }),
  );

  const applications = demoApplications(now, cvPath);
  const rows = applications.map((app) => ({
    id: app.id,
    user_id: userId,
    company: app.company,
    role: app.role,
    category: app.category,
    status: app.status,
    applied_date: app.appliedDate || null,
    follow_up_date: app.followUpDate || null,
    payload: app,
    updated_at: app.updatedAt,
  }));
  check("save applications", await admin.from("applications").upsert(rows, { onConflict: "id" }));
  const { count } = check(
    "remove extra applications",
    await admin
      .from("applications")
      .delete({ count: "exact" })
      .eq("user_id", userId)
      .not("id", "in", `(${rows.map((row) => row.id).join(",")})`),
  );

  await saveUploadedCandidateProfile({
    userId,
    fileName: DEMO_CV_NAME,
    fileType: "text/plain",
    bytes: cvBytes,
    text: DEMO_CV_TEXT,
  });
  const removedFiles = await removeOtherFiles(userId, cvPath);

  return { applications: rows.length, removedApplications: count || 0, removedFiles };
}
