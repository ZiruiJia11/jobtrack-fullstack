import { describe, expect, it } from "vitest";

import { ownsStoragePath } from "@/lib/storage-path";

const me = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";

describe("ownsStoragePath", () => {
  it("accepts the paths the upload route creates", () => {
    expect(ownsStoragePath(me, `${me}/app-1/1700000000000-My CV (final).pdf`)).toBe(true);
  });

  it.each([
    ["another user's folder", `${other}/app/cv.pdf`],
    ["parent traversal", `${me}/../${other}/app/cv.pdf`],
    ["traversal into another bucket", `${me}/../../candidate-profiles/${other}/profile.json`],
    ["encoded traversal", `${me}/%2e%2e/${other}/app/cv.pdf`],
    ["backslash traversal", `${me}/..\\${other}/cv.pdf`],
    ["empty segment", `${me}//cv.pdf`],
    ["query injection", `${me}/cv.pdf?x=1`],
    ["folder only", me],
    ["id prefix", `${me}0/cv.pdf`],
  ])("rejects %s", (_name, path) => {
    expect(ownsStoragePath(me, path)).toBe(false);
  });
});
