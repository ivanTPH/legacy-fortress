import type { CSSProperties } from "react";
import type { DashboardReviewPanel, ContactInviteDisplay } from "./dashboardTypes";

export const overviewIconStyle = {
  width: 28,
  height: 28,
  borderRadius: 10,
  background: "var(--lf-surface-page)",
  border: "1px solid var(--lf-border)",
  color: "var(--lf-text)",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
} satisfies CSSProperties;

export const planLimitStatusButtonStyle = {
  border: "1px solid var(--lf-status-pending-bg)",
  borderRadius: 12,
  background: "var(--lf-status-pending-bg)",
  color: "var(--lf-status-pending-text)",
  padding: "10px 12px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  fontSize: 13,
  textAlign: "left",
  cursor: "pointer",
} satisfies CSSProperties;

export const commandCardHeaderStyle = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  minWidth: 0,
} satisfies CSSProperties;

export function commandIconStyle(tone: DashboardReviewPanel["tone"] | ContactInviteDisplay["tone"] = "default"): CSSProperties {
  const styles = {
    default: { background: "var(--lf-surface-page)", color: "var(--lf-text)", border: "1px solid var(--lf-border)" },
    warning: { background: "var(--lf-status-pending-bg)", color: "var(--lf-status-pending-text)", border: "1px solid var(--lf-status-pending-bg)" },
    success: { background: "var(--lf-status-approved-bg)", color: "var(--lf-status-approved-text)", border: "1px solid var(--lf-status-approved-bg)" },
    danger: { background: "var(--lf-status-rejected-bg)", color: "var(--lf-status-rejected-text)", border: "1px solid var(--lf-status-rejected-bg)" },
  }[tone ?? "default"];

  return {
    width: 38,
    height: 38,
    borderRadius: 12,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    ...styles,
  };
}

export const commandEyebrowStyle = {
  color: "var(--lf-text-secondary)",
  fontSize: 13,
  fontWeight: 800,
  letterSpacing: 0,
  textTransform: "uppercase",
} satisfies CSSProperties;

export const commandDescriptionStyle = {
  margin: 0,
  color: "var(--lf-text-secondary)",
  fontSize: 13,
  lineHeight: 1.45,
} satisfies CSSProperties;

export const trustCueStyle = {
  borderRadius: 10,
  background: "var(--lf-surface-page)",
  color: "#5b4a40",
  padding: "8px 10px",
  fontSize: 13,
} satisfies CSSProperties;

export const quickFormStyle = {
  border: "1px solid var(--lf-border)",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  padding: 14,
  display: "grid",
  gap: 12,
} satisfies CSSProperties;

export const quickFormGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
  gap: 12,
} satisfies CSSProperties;

export const quickFormActionWrapStyle = {
  display: "grid",
  gap: 10,
} satisfies CSSProperties;

export const quickFormErrorStyle = {
  border: "1px solid var(--lf-status-rejected-bg)",
  borderRadius: 10,
  background: "var(--lf-status-rejected-bg)",
  color: "var(--lf-status-rejected-text)",
  padding: "8px 10px",
  fontSize: 13,
  fontWeight: 700,
} satisfies CSSProperties;

export const primaryCommandButtonStyle = {
  border: "1px solid #2b201b",
  borderRadius: 10,
  background: "#2b201b",
  color: "var(--lf-primary-text)",
  minHeight: 40,
  padding: "0 14px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  fontWeight: 750,
  cursor: "pointer",
  width: "fit-content",
} satisfies CSSProperties;

export const ghostCommandButtonStyle = {
  border: "1px solid #d9d1cb",
  borderRadius: 10,
  background: "var(--lf-surface-card)",
  color: "var(--lf-text)",
  minHeight: 40,
  padding: "0 14px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  fontWeight: 750,
  cursor: "pointer",
} satisfies CSSProperties;

export const miniStatusRowStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "center",
  gap: 10,
  border: "1px solid #f0e9e3",
  borderRadius: 10,
  padding: 10,
  background: "var(--lf-surface-card)",
} satisfies CSSProperties;

export function statusBadgeStyle(tone: ContactInviteDisplay["tone"], mode: "button" | "disabled" | "status" = "button"): CSSProperties {
  const palette = {
    default: { background: "var(--lf-surface-page)", color: "var(--lf-text)", border: "1px solid #e7ded7" },
    warning: { background: "var(--lf-status-pending-bg)", color: "var(--lf-status-pending-text)", border: "1px solid var(--lf-status-pending-bg)" },
    success: { background: "var(--lf-status-approved-bg)", color: "var(--lf-status-approved-text)", border: "1px solid var(--lf-status-approved-bg)" },
    danger: { background: "var(--lf-status-rejected-bg)", color: "var(--lf-status-rejected-text)", border: "1px solid var(--lf-status-rejected-bg)" },
  }[tone];

  return {
    border: palette.border,
    background: palette.background,
    color: palette.color,
    borderRadius: 999,
    padding: "6px 9px",
    fontSize: 13,
    fontWeight: 800,
    whiteSpace: "nowrap",
    minHeight: 32,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    cursor: mode === "button" ? "pointer" : "default",
    opacity: mode === "disabled" ? 0.72 : 1,
  };
}

export const compactEmptyStateStyle = {
  border: "1px dashed #d8d1cc",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  color: "#6f645d",
  padding: 12,
  fontSize: 13,
  lineHeight: 1.45,
} satisfies CSSProperties;

export function reviewPanelStyle(tone: DashboardReviewPanel["tone"] = "default"): CSSProperties {
  const palette = tone === "success"
    ? { border: "var(--lf-status-approved-bg)", background: "#f7fbf7" }
    : tone === "warning"
      ? { border: "var(--lf-status-pending-bg)", background: "#fffaf4" }
      : { border: "#d7cabe", background: "var(--lf-surface-card)" };

  return {
    border: `1px solid ${palette.border}`,
    borderRadius: 14,
    background: palette.background,
    padding: 14,
    display: "grid",
    gap: 12,
  };
}

export const readinessSnapshotGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
  gap: 10,
} satisfies CSSProperties;

export const readinessSnapshotStyle = {
  border: "1px solid var(--lf-border)",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  padding: 12,
  display: "grid",
  gap: 4,
} satisfies CSSProperties;

export const readinessActionPanelStyle = {
  border: "1px solid var(--lf-border)",
  borderRadius: 14,
  background: "var(--lf-surface-card)",
  padding: 14,
  display: "grid",
  gap: 12,
} satisfies CSSProperties;

export const readinessPanelHeaderStyle = {
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr)",
  alignItems: "center",
  gap: 10,
} satisfies CSSProperties;

export const readinessUploadGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
  gap: 10,
} satisfies CSSProperties;

export const readinessUploadActionStyle = {
  textDecoration: "none",
  border: "1px solid var(--lf-border)",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  padding: 12,
  color: "var(--lf-text)",
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr) auto",
  alignItems: "center",
  gap: 10,
} satisfies CSSProperties;

export const readinessGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
  gap: 10,
} satisfies CSSProperties;

export function readinessItemStyle(complete: boolean): CSSProperties {
  return {
    border: complete ? "1px solid #d7eadb" : "1px solid #ece5df",
    borderRadius: 12,
    background: complete ? "#f7fbf7" : "#fff",
    padding: 12,
    color: "var(--lf-text)",
    display: "grid",
    gridTemplateColumns: "auto minmax(0, 1fr)",
    alignItems: "center",
    gap: 10,
    minHeight: 66,
    textAlign: "left",
    font: "inherit",
    cursor: "pointer",
  };
}

export function readinessItemIconStyle(complete: boolean): CSSProperties {
  return {
    width: 32,
    height: 32,
    borderRadius: 10,
    background: complete ? "#e7f4ea" : "#f7f3f0",
    color: complete ? "#166534" : "#3a2118",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  };
}

export const searchResultsPanelStyle = {
  border: "1px solid #e5e0dc",
  borderRadius: 16,
  background: "var(--lf-surface-card)",
  padding: 16,
  display: "grid",
  gap: 12,
} satisfies CSSProperties;

export const searchEmptyStateStyle = {
  border: "1px dashed #d8d1cc",
  borderRadius: 14,
  padding: 14,
  color: "#6f645d",
  background: "var(--lf-surface-card)",
} satisfies CSSProperties;

export const searchResetButtonStyle = {
  border: "1px solid #ded6d1",
  borderRadius: 999,
  background: "var(--lf-surface-card)",
  color: "var(--lf-text)",
  padding: "7px 12px",
  fontSize: 13,
  fontWeight: 700,
  justifySelf: "start",
  cursor: "pointer",
} satisfies CSSProperties;

export const searchResultStyle = {
  textDecoration: "none",
  color: "var(--lf-text)",
  border: "1px solid var(--lf-border)",
  borderRadius: 14,
  background: "var(--lf-surface-card)",
  padding: 12,
  display: "flex",
  alignItems: "center",
  gap: 10,
} satisfies CSSProperties;

export const searchResultIconStyle = {
  width: 32,
  height: 32,
  borderRadius: 10,
  background: "var(--lf-surface-page)",
  border: "1px solid var(--lf-border)",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  color: "var(--lf-text)",
  flexShrink: 0,
} satisfies CSSProperties;

export const DASHBOARD_SEARCH_LINKS = [
  {
    id: "contacts",
    label: "Contacts",
    description: "Open the shared contacts workspace.",
    href: "/contacts",
    icon: "contacts",
    keywords: ["people", "executors", "trustees", "advisors"],
  },
  {
    id: "profile",
    label: "Account details",
    description: "Update your account name, phone, and address details.",
    href: "/profile",
    icon: "account_circle",
    keywords: ["profile", "account", "phone", "avatar"],
  },
  {
    id: "legal-identity",
    label: "Identity documents",
    description: "Review legal identity documents and linked contacts.",
    href: "/identity-documents",
    icon: "badge",
    keywords: ["passport", "driving licence", "identity"],
  },
  {
    id: "social-media",
    label: "Social media",
    description: "Open saved social media records.",
    href: "/personal/social-media",
    icon: "public",
    keywords: ["digital", "accounts", "social"],
  },
] satisfies Array<{
  id: string;
  label: string;
  description: string;
  href: string;
  icon: string;
  keywords: string[];
}>;
