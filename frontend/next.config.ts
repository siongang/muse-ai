import type { NextConfig } from "next";
import { normalizeApiRoot } from "./src/api-client/api-root";

const nextConfig: NextConfig = {
  async rewrites() {
    const apiRoot = normalizeApiRoot(process.env.NEXT_PUBLIC_API_BASE_URL);
    return [
      {
        source: "/api/:path*",
        destination: `${apiRoot}/:path*`,
      },
    ];
  },
};

export default nextConfig;
