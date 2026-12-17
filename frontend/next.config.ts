import type { NextConfig } from "next";
import { normalizeApiRoot } from "./src/api-client/api-root";

const nextConfig: NextConfig = {
  experimental: {
    // Next.js buffers the fallback rewrite body. Allow 50 MiB of audio plus multipart overhead.
    // In production, route /api directly to FastAPI through the protected edge.
    proxyClientMaxBodySize: 51 * 1024 * 1024,
    // Allow the Study client's 180-second deadline for YouTube download and conversion.
    proxyTimeout: 190_000,
  },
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
