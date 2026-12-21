import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "192.168.0.216"],
  // Self-contained server bundle for the Docker image (see Dockerfile).
  output: "standalone",
};

export default nextConfig;
