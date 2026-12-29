import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvFile(filePath) {
  const env = {};
  let contents = "";
  try {
    contents = fs.readFileSync(filePath, "utf8");
  } catch {
    return env;
  }
  for (const line of contents.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    env[trimmed.slice(0, separator)] = trimmed.slice(separator + 1);
  }
  return env;
}

const fileEnv = loadEnvFile(path.join(process.cwd(), ".env.local"));
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  fileEnv.NEXT_PUBLIC_SUPABASE_URL ??
  "http://127.0.0.1:54321";
const serviceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  fileEnv.SUPABASE_SERVICE_ROLE_KEY;

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(supabaseUrl)) {
  console.error(
    `Refusing to seed demo accounts against non-local Supabase URL: ${supabaseUrl}`,
  );
  process.exit(1);
}

if (!serviceRoleKey) {
  console.error(
    "Missing SUPABASE_SERVICE_ROLE_KEY. Run `npx supabase status -o env` and add it to .env.local.",
  );
  process.exit(1);
}

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const accounts = [
  {
    email: "customer@tyempire.test",
    password: "Customer@2026",
    role: "customer",
    appRole: null,
    firstName: "Demo",
    lastName: "Customer",
    loginPath: "/login",
  },
  {
    email: "admin@tyempire.test",
    password: "Admin@2026",
    role: "super_admin",
    appRole: "admin",
    firstName: "Demo",
    lastName: "Admin",
    loginPath: "/admin/login",
  },
];

async function findUserByEmail(email) {
  let page = 1;
  while (page <= 20) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    const match = data.users.find(
      (user) => user.email?.toLowerCase() === email.toLowerCase(),
    );
    if (match) return match;
    if (data.users.length < 200) return null;
    page += 1;
  }
  return null;
}

async function upsertAccount(account) {
  const metadata = {
    first_name: account.firstName,
    last_name: account.lastName,
  };
  const existing = await findUserByEmail(account.email);
  const appMetadata = {
    ...(existing?.app_metadata ?? {}),
    ...(account.appRole ? { role: account.appRole } : {}),
  };
  if (!account.appRole) delete appMetadata.role;

  let userId;
  if (existing) {
    const { data, error } = await admin.auth.admin.updateUserById(
      existing.id,
      {
        password: account.password,
        email_confirm: true,
        user_metadata: metadata,
        app_metadata: appMetadata,
      },
    );
    if (error) throw error;
    userId = data.user.id;
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: account.email,
      password: account.password,
      email_confirm: true,
      user_metadata: metadata,
      app_metadata: appMetadata,
    });
    if (error) throw error;
    userId = data.user.id;
  }

  const { error: roleError } = await admin.from("user_roles").upsert(
    { user_id: userId, role: account.role, is_active: true },
    { onConflict: "user_id" },
  );
  if (roleError) throw roleError;

  const { error: profileError } = await admin
    .from("customer_profiles")
    .update({
      email: account.email,
      first_name: account.firstName,
      last_name: account.lastName,
      full_name: `${account.firstName} ${account.lastName}`,
      account_status: "active",
    })
    .eq("id", userId);
  if (profileError) throw profileError;

  return { ...account, userId };
}

const results = [];
for (const account of accounts) {
  results.push(await upsertAccount(account));
}

console.log(`Seeded ${results.length} local accounts on ${supabaseUrl}:`);
for (const account of results) {
  console.log(
    `  ${account.role.padEnd(12)} ${account.email} / ${account.password}  → ${account.loginPath}`,
  );
}
