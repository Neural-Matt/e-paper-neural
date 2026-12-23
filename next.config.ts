import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // These load native or WebAssembly files at run time, so they must not be bundled.
  serverExternalPackages: ["pg", "@electric-sql/pglite", "nodemailer"],
  outputFileTracingExcludes: { "*": ["./.data/**"] },
};

export default nextConfig;
