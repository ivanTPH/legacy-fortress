import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";
const deploymentUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.COOLIFY_URL || "";
const publicSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicSupabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const linkedPeopleFlag = process.env.NEXT_PUBLIC_LINKED_PEOPLE_V52;
const linkedPeopleEnabled = linkedPeopleFlag === "true" || (
  linkedPeopleFlag === undefined && publicSupabaseUrl === "https://supabase-test.mylegacyfortress.com"
);
const extractionFlag = process.env.NEXT_PUBLIC_DOCUMENT_EXTRACTION;
// In-house document reading is enabled on the TEST environment only until the owner approves wider use.
const documentExtractionEnabled = extractionFlag === "true" || (
  extractionFlag === undefined && publicSupabaseUrl === "https://supabase-test.mylegacyfortress.com"
);
const passkeysFlag = process.env.NEXT_PUBLIC_PASSKEYS_ENABLED;
// Passkeys (owner-approved two-step sign-in): on for TEST builds by default, never implied anywhere else.
const passkeysEnabled = passkeysFlag === "true" || (
  passkeysFlag === undefined && publicSupabaseUrl === "https://supabase-test.mylegacyfortress.com"
);
const buildCommitSha = getBuildCommitSha();
const buildId = buildCommitSha.slice(0, 12) || process.env.LF_BUILD_ID || "unknown";
const localDevelopmentConnectSrc = isProduction ? [] : ["http://127.0.0.1:55421"];
const localDevelopmentImgSrc = isProduction ? [] : ["http://127.0.0.1:55421"];
const shouldUpgradeInsecureRequests = isProduction && (!deploymentUrl || isHttpsUrl(deploymentUrl));

function isHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  `img-src 'self' data: blob: https:${localDevelopmentImgSrc.length ? ` ${localDevelopmentImgSrc.join(" ")}` : ""}`,
  "font-src 'self' data: https:",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  `connect-src 'self' https:${localDevelopmentConnectSrc.length ? ` ${localDevelopmentConnectSrc.join(" ")}` : ""}`,
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  ...(shouldUpgradeInsecureRequests ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    // Camera on our own pages only, for the live ID check selfie.
    value: "camera=(self), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin",
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-origin",
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "off",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy,
  },
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  serverExternalPackages: ["@vladmandic/human", "@tensorflow/tfjs", "@tensorflow/tfjs-backend-wasm", "pdfjs-dist", "tesseract.js", "tesseract.js-core", "@tesseract.js-data/eng", "@napi-rs/canvas"],
  allowedDevOrigins: ["127.0.0.1"],
  env: {
    ...(publicSupabaseUrl ? { NEXT_PUBLIC_SUPABASE_URL: publicSupabaseUrl } : {}),
    ...(publicSupabaseAnonKey ? { NEXT_PUBLIC_SUPABASE_ANON_KEY: publicSupabaseAnonKey } : {}),
    NEXT_PUBLIC_LINKED_PEOPLE_V52: linkedPeopleEnabled ? "true" : "false",
    NEXT_PUBLIC_DOCUMENT_EXTRACTION: documentExtractionEnabled ? "true" : "false",
    NEXT_PUBLIC_PASSKEYS_ENABLED: passkeysEnabled ? "true" : "false",
  },
  generateBuildId: async () => buildId,
  // The public website (owner decision 7 Nov 2026): the home page and its pages are static files in
  // public/site. Signing in, signing up and the Vault are unchanged.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/site/index.html" },
        ...["how-it-works", "journey", "pricing", "partners", "contact", "privacy", "terms", "digital-legacy", "family-guides"].map((page) => ({ source: `/${page}`, destination: `/site/${page}.html` })),
        { source: "/partners/guide", destination: "/site/partner-guide.html" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/fonts/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/:path*.png",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=3600, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },
};

function getBuildCommitSha() {
  const fromEnv =
    process.env.LF_BUILD_COMMIT_SHA ||
    process.env.GIT_COMMIT_SHA ||
    process.env.SOURCE_COMMIT ||
    process.env.COOLIFY_GIT_COMMIT_SHA ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    "";
  if (/^[0-9a-f]{7,40}$/i.test(fromEnv)) return fromEnv;
  try {
    const childProcess = (process as typeof process & {
      getBuiltinModule?: (name: "node:child_process") => { execSync: (command: string, options: { encoding: "utf8"; stdio: ["ignore", "pipe", "ignore"] }) => string };
    }).getBuiltinModule?.("node:child_process");
    return childProcess?.execSync("git rev-parse HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() ?? "";
  } catch {
    return "";
  }
}

export default nextConfig;
