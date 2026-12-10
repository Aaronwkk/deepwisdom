import type { NextConfig } from "next";

const config: NextConfig = {
  basePath: process.env.NEXT_PUBLIC_BASE_PATH ?? "",
  output: "export",
  trailingSlash: true,
  poweredByHeader: false,
};

export default config;
