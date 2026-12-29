import { isDeepStrictEqual as equal } from "node:util";

export function checked(ok) {
  if (!ok) throw new Error("STOP");
}
const own = (obj, key) => Object.hasOwn(obj, key);
// Accept only explicit, bounded lifetimes from either Access resource.
export function seconds(value) {
  if (typeof value !== "string") return null;
  const match = /^(?:(\d{1,3})h)?(?:(\d{1,5})m)?(?:(\d{1,7})s)?$/.exec(value);
  if (!match) return null;
  const n =
    Number(match[1] || 0) * 3600 +
    Number(match[2] || 0) * 60 +
    Number(match[3] || 0);
  return n > 0 && n <= 744 * 3600 ? n : null;
}

// Reject unknown application and embedded policy fields, including on other Worker destinations.
const booleans = new Set([
  "allow_authenticate_via_warp",
  "allow_iframe",
  "app_launcher_visible",
  "eager_redirect_cookie_setting",
  "enable_binding_cookie",
  "http_only_cookie_attribute",
  "options_preflight_bypass",
  "path_cookie_attribute",
  "service_auth_401_redirect",
  "skip_interstitial",
  "use_clientless_isolation_app_launcher_url",
]);
const strings = new Set([
  "custom_deny_message",
  "custom_deny_url",
  "custom_non_identity_deny_url",
  "logo_url",
  "read_service_tokens_from_header",
  "same_site_cookie_attribute",
]);
const core = new Set([
  "id",
  "uid",
  "aud",
  "created_at",
  "updated_at",
  "type",
  "name",
  "domain",
  "self_hosted_domains",
  "destinations",
  "allowed_idps",
  "auto_redirect_to_identity",
  "policies",
  "session_duration",
]);
const linkFields = new Set([
  "id",
  "precedence",
  "account_id",
  "decision",
  "name",
  "include",
  "require",
  "exclude",
  "reusable",
  "app_count",
  "isolation_required",
  "approval_required",
  "purpose_justification_required",
]);

function knownOption(key, value) {
  return (
    (booleans.has(key) && typeof value === "boolean") ||
    (strings.has(key) && typeof value === "string") ||
    ((key === "custom_pages" || key === "tags") &&
      Array.isArray(value) &&
      value.every((page) => typeof page === "string"))
  );
}

export function knownWorkerShape(app, link) {
  return (
    Object.entries(app).every(
      ([key, value]) => core.has(key) || knownOption(key, value),
    ) &&
    Object.keys(link).every(
      (key) =>
        linkFields.has(key) ||
        [
          "created_at",
          "updated_at",
          "uid",
          "session_duration",
          "connection_rules",
        ].includes(key),
    )
  );
}

// Check the attachment, including any returned identity and transport metadata.
function readTimestamp(value) {
  if (typeof value !== "string") return false;
  const parts =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  if (!parts) return false;
  const local = new Date(`${parts[1]}Z`);
  return (
    Number.isFinite(local.valueOf()) &&
    local.toISOString().slice(0, 19) === parts[1]
  );
}

export function checkAppShape(app, link, account) {
  checked(
    !own(app, "domain") &&
      (!own(app, "uid") || app.uid === app.id) &&
      knownWorkerShape(app, link) &&
      (!own(link, "uid") || link.uid === link.id) &&
      (!own(link, "account_id") || link.account_id === account) &&
      ["created_at", "updated_at"].every(
        (key) => !own(link, key) || readTimestamp(link[key]),
      ),
  );
}

export function checkSameOptions(listed, detail) {
  checked(
    typeof listed.aud === "string" &&
      /^\S+$/.test(listed.aud) &&
      listed.aud === detail.aud,
  );
  checked(listed.policies[0].account_id === detail.policies[0].account_id);
  for (const key of new Set([...Object.keys(listed), ...Object.keys(detail)])) {
    if (!core.has(key)) checked(equal(listed[key], detail[key]));
  }
}
