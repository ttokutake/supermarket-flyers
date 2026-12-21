// Logical aliases only. Account values and real addresses stay outside the repo.
export interface Family {
  ACCESS_OWNER_EMAIL?: string;
  ACCESS_PARTNER_EMAIL?: string;
}
export function members(env: Family) {
  const emails = [env.ACCESS_OWNER_EMAIL, env.ACCESS_PARTNER_EMAIL].map(
    (value) => value?.trim().toLowerCase() ?? "",
  );
  if (
    new Set(emails).size !== 2 ||
    emails.some(
      (email) => !/^[^@\s*,;<>]+@[^@\s*,;<>]+\.[^@\s*,;<>]+$/.test(email),
    )
  )
    throw Error("Two exact email addresses required");
  return emails;
}

// Offline desired state for the self-hosted application. Never submits a request.
export function accessPlan(env: Family, workerId: string, googleIdp: string) {
  if (
    !/^[a-f0-9]{32}$/.test(workerId) ||
    !/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(
      googleIdp,
    )
  )
    throw Error("Missing Worker or Google IdP");
  return {
    name: "Supermarket Flyers",
    type: "self_hosted",
    destinations: [{ type: "worker", worker_id: workerId }],
    allowed_idps: [googleIdp],
    allow_authenticate_via_warp: false,
    options_preflight_bypass: false,
    app_launcher_visible: false,
    session_duration: "24h",
    policies: [
      {
        name: "Household",
        precedence: 1,
        decision: "allow",
        include: members(env).map((email) => ({ email: { email } })),
        require: [{ login_method: { id: googleIdp } }],
        exclude: [],
      },
    ],
  };
}
