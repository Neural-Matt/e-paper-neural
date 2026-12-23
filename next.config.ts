import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Only for the self-hosted package made by deploy/package.sh. Vercel builds are unchanged.
  ...(process.env.TITAN_STANDALONE === "true" ? { output: "standalone" as const } : {}),
  // These load native or WebAssembly files at run time, so they must not be bundled.
  serverExternalPackages: ["pg", "@electric-sql/pglite", "nodemailer"],
  outputFileTracingExcludes: { "*": ["./.data/**"] },
};

export default nextConfig;
