import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["better-sqlite3", "ffmpeg-static", "ffprobe-static"],
  outputFileTracingExcludes: {
    "/*": [".clipflow-data/**/*", ".clipflow-media/**/*"],
  },
};

export default nextConfig;
