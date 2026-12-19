import { getSupabaseAdmin } from "./supabase-server";

export const APPLICATION_FILES_BUCKET = "application-files";
export const MAX_APPLICATION_FILE_SIZE = 10 * 1024 * 1024;

let bucketReady = false;

export async function ensureApplicationFilesBucket() {
  if (bucketReady) return;
  const admin = getSupabaseAdmin();
  const { data } = await admin.storage.getBucket(APPLICATION_FILES_BUCKET);
  if (!data) {
    const { error } = await admin.storage.createBucket(APPLICATION_FILES_BUCKET, {
      public: false,
      fileSizeLimit: MAX_APPLICATION_FILE_SIZE,
    });
    if (error && !error.message.toLowerCase().includes("already exists")) throw error;
  }
  bucketReady = true;
}
