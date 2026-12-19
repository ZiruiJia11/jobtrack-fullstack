import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Prompts are read from disk at run time, so they must ship with these routes.
  outputFileTracingIncludes: {
    "/api/assistant/*": ["./prompts/*.md"],
  },
};

export default nextConfig;
