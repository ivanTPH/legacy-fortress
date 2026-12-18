import type { ActionCentreTask } from "./ActionQueuePanel";
import type { CollaboratorRole } from "../../../../lib/access-control/roles";
import type { ContactDiscoveryRow, ContactInviteDisplay, DashboardInviteOverride } from "./dashboardTypes";

export function getContactInviteDisplay(contact: ContactDiscoveryRow, override?: DashboardInviteOverride): ContactInviteDisplay {
  if (override === "sending") {
    return {
      label: "Sending",
      detail: "Sending the invite now.",
      href: `/contacts?contact=${contact.id}`,
      ctaLabel: "Sending invite",
      tone: "default",
      action: "disabled",
      icon: "hourglass_top",
    };
  }
  if (override === "sent") {
    return {
      label: "Sent",
      detail: "Invite sent. Waiting for the contact to respond.",
      href: `/contacts?contact=${contact.id}`,
      ctaLabel: "Review invitation",
      tone: "warning",
      action: "status",
      icon: "mark_email_read",
    };
  }
  if (override === "pending") {
    return {
      label: "Pending",
      detail: "Waiting for the contact to respond.",
      href: `/contacts?contact=${contact.id}`,
      ctaLabel: "Review invitation",
      tone: "warning",
      action: "resend",
      icon: "schedule",
    };
  }
  if (override === "plan_limit") {
    return {
      label: "Plan limit reached",
      detail: "Your current plan needs review before more invites can be sent.",
      href: "/account/billing?reason=invite-status",
      ctaLabel: "Review subscription",
      tone: "danger",
      action: "billing",
      icon: "credit_card",
    };
  }
  if (override === "failed") {
    return {
      label: "Failed",
      detail: "Invite could not be sent. Review the contact details before trying again.",
      href: `/contacts?contact=${contact.id}`,
      ctaLabel: "Review contact",
      tone: "danger",
      action: "open",
      icon: "error",
    };
  }

  const normalizedStatus = String(contact.invite_status ?? "").trim().toLowerCase();
  const verificationStatus = String(contact.verification_status ?? "").trim().toLowerCase();
  const contactHref = `/contacts?contact=${contact.id}`;

  if (
    normalizedStatus.includes("accepted") ||
    normalizedStatus.includes("activated") ||
    (normalizedStatus.includes("verified") && !/(^|_)(not|un)_?verified/.test(normalizedStatus)) ||
    verificationStatus === "verified"
  ) {
    return {
      label: "Accepted",
      detail: "Access invitation accepted.",
      href: contactHref,
      ctaLabel: "Review contact",
      tone: "success",
      action: "status",
      icon: "verified",
    };
  }

  if (
    normalizedStatus.includes("limit") ||
    normalizedStatus.includes("blocked")
  ) {
    return {
      label: "Plan limit reached",
      detail: "Your current plan needs review before more invites can be sent.",
      href: "/account/billing?reason=invite-status",
      ctaLabel: "Review subscription",
      tone: "danger",
      action: "billing",
      icon: "credit_card",
    };
  }

  if (
    normalizedStatus.includes("failed") ||
    normalizedStatus.includes("error")
  ) {
    return {
      label: "Failed",
      detail: "Invite could not be sent. Review the contact details before trying again.",
      href: contactHref,
      ctaLabel: "Review contact",
      tone: "danger",
      action: "open",
      icon: "error",
    };
  }

  if (normalizedStatus.includes("pending")) {
    return {
      label: "Pending",
      detail: "Waiting for the contact to respond.",
      href: contactHref,
      ctaLabel: "Resend invite",
      tone: "warning",
      action: "resend",
      icon: "schedule",
    };
  }

  if (normalizedStatus.includes("sent") || normalizedStatus.includes("invite_sent")) {
    return {
      label: "Pending",
      detail: "Invite sent and awaiting response.",
      href: contactHref,
      ctaLabel: "Resend invite",
      tone: "warning",
      action: "resend",
      icon: "schedule",
    };
  }

  return {
    label: "Send invite",
    detail: contact.email ? "Ready to invite from Contacts." : "Add an email before sending an invite.",
    href: contactHref,
    ctaLabel: contact.email ? "Send invite" : "Open contact",
    tone: "default",
    action: contact.email ? "send" : "open",
    icon: contact.email ? "send" : "edit",
  };
}

export function normalizeDashboardContactRole(value: string | null | undefined): CollaboratorRole {
  const normalized = String(value ?? "").trim().toLowerCase();
  const allowed = new Set<CollaboratorRole>([
    "professional_advisor",
    "accountant",
    "financial_advisor",
    "lawyer",
    "trustee",
    "executor",
    "power_of_attorney",
    "friend_or_family",
  ]);
  if (allowed.has(normalized as CollaboratorRole)) return normalized as CollaboratorRole;
  if (normalized.includes("trustee")) return "trustee";
  if (normalized.includes("executor")) return "executor";
  if (normalized.includes("attorney")) return "power_of_attorney";
  if (normalized.includes("accountant")) return "accountant";
  if (normalized.includes("lawyer") || normalized.includes("solicitor")) return "lawyer";
  if (normalized.includes("advisor") || normalized.includes("adviser")) return "professional_advisor";
  return "friend_or_family";
}

export function resolveDashboardTaskType(metadata: Record<string, unknown>): ActionCentreTask["type"] {
  const raw = String(metadata["task_type"] ?? metadata["type"] ?? "").trim().toLowerCase();
  if (raw === "system_generated" || raw === "system") return "system_generated";
  if (raw === "reminder") return "reminder";
  return "user_created";
}

export function isPlanLimitStatus(value: string) {
  return value.toLowerCase().includes("starter plan limit reached");
}

export function stripStatusPrefix(value: string) {
  return value.replace(/^[✅⚠️❌]\s*/u, "");
}
