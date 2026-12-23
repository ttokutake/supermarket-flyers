import { isDeepStrictEqual as equal } from "node:util";
import { checked } from "./preserve.mjs";

const alias = /^[a-z][a-z0-9-]{0,31}$/;
const email = /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function validMembers(names) {
  return (
    Array.isArray(names) &&
    names.length >= 1 &&
    names.length <= 8 &&
    names.every((n) => typeof n === "string" && alias.test(n)) &&
    names.includes("owner") &&
    equal(names, [...new Set(names)].sort())
  );
}

function registrations(env, base, desired) {
  const aliases = [...base.email_aliases, ...desired.email_aliases];
  // Accept the previous registration until the repository secret is migrated.
  const entries = aliases.some((name) => name !== "owner")
    ? JSON.parse(env.ACCESS_ALLOWED_EMAILS_JSON)
    : [];
  checked(Array.isArray(entries));
  if (entries.some((entry) => typeof entry === "string")) {
    const names = ["owner", ...new Set(aliases.filter((n) => n !== "owner"))];
    checked(entries.length === names.length);
    return names.map((name, i) => [name, entries[i]]);
  }
  checked(entries.length <= 7);
  entries.push(["owner", env.ACCESS_OWNER_EMAIL]);
  return entries;
}

export function policyMembers(env, base, desired) {
  const entries = registrations(env, base, desired);
  const byName = new Map();
  const byEmail = new Map();
  const seen = new Set();
  for (const pair of entries) {
    checked(Array.isArray(pair) && pair.length === 2);
    const [name, address] = pair;
    checked(
      typeof name === "string" &&
        alias.test(name) &&
        !byName.has(name) &&
        typeof address === "string" &&
        address.length <= 254 &&
        email.test(address) &&
        !seen.has(address.toLowerCase()),
    );
    // Reject case-only collisions, but never fold an address for lookup or PUT.
    seen.add(address.toLowerCase());
    byName.set(name, address);
    byEmail.set(address, name);
  }
  const aliases = [...base.email_aliases, ...desired.email_aliases];
  checked(aliases.every((name) => byName.has(name)));
  return {
    read(rules) {
      if (!Array.isArray(rules)) return null;
      const names = [];
      for (const rule of rules) {
        const address = rule?.email?.email;
        if (
          !rule?.email ||
          Object.keys(rule).length !== 1 ||
          Object.keys(rule.email).length !== 1 ||
          typeof address !== "string" ||
          !email.test(address)
        )
          return null;
        const name = byEmail.get(address);
        if (!name) return null;
        names.push(name);
      }
      names.sort();
      return validMembers(names) ? names : null;
    },
    write(names) {
      checked(validMembers(names) && names.every((name) => byName.has(name)));
      return names.map((name) => ({ email: { email: byName.get(name) } }));
    },
  };
}
