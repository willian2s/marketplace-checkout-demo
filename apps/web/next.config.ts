import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O E2E sobe outro `next dev` com pasta própria, sem brigar com o de trabalho.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
