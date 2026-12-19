const SAFE_SEGMENT = /^[\w.\-() ]+$/;

/** True for a single path segment that cannot traverse or be re-encoded. */
export function isSafePathSegment(segment: string) {
  return SAFE_SEGMENT.test(segment) && segment !== "." && segment !== "..";
}

/**
 * Checks that a storage path is inside the user's own folder.
 *
 * A prefix check alone is not enough: storage-js puts the path in a URL, and
 * URL parsing collapses "..", "%2e%2e" and "\" segments. "me/../other/cv.pdf"
 * would pass startsWith("me/") and then resolve to another user's file, with
 * the service role bypassing RLS. Only plain segments are accepted.
 */
export function ownsStoragePath(userId: string, path: string) {
  const segments = path.split("/");
  return Boolean(userId) && segments.length >= 2 && segments[0] === userId && segments.every(isSafePathSegment);
}
