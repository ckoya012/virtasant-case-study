import type { NextConfig } from "next"

const config: NextConfig = {
  reactCompiler: true, // memoizes for us: no useMemo / useCallback in this codebase
  poweredByHeader: false,
  experimental: { optimizePackageImports: ["lucide-react", "echarts"] },
  // The agent's harness runs in Node as-is: native SQLite, WebAssembly and dynamic provider imports.
  serverExternalPackages: [
    "@earendil-works/pi-durable",
    "@earendil-works/pi-ai",
    "@earendil-works/chord",
    "@duckdb/node-api",
  ],
}

export default config
