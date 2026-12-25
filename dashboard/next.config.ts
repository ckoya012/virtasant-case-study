import type { NextConfig } from "next";

const config: NextConfig = {
  reactCompiler: true, // memoizes for us: no useMemo / useCallback in this codebase
  poweredByHeader: false,
  experimental: { optimizePackageImports: ["lucide-react", "echarts"] },
};

export default config;
