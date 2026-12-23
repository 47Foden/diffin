export default {
  distDir: "dist",
  devIndicators: false,
  outputFileTracingIncludes: {
    "/api/card": ["./data/cache/demo-*.json"],
    "/api/chat": ["./data/cache/demo-*.json"],
  },
  serverExternalPackages: ["pdfjs-dist"],
  experimental: { cpus: 2 },
};
