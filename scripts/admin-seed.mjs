import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import postgres from "postgres";

const databaseUrl =
  process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim();
const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;

if (!databaseUrl) {
  console.error("Error: DATABASE_URL or POSTGRES_URL is required.");
  process.exit(1);
}

if (!initialPassword || initialPassword.length < 8) {
  console.error(
    "Error: ADMIN_INITIAL_PASSWORD is required and must be at least 8 characters.",
  );
  process.exit(1);
}

const sql = postgres(databaseUrl, { max: 1 });

try {
  const id = `adm_${crypto.randomBytes(12).toString("hex")}`;
  const passwordHash = await bcrypt.hash(initialPassword, 10);

  const inserted = await sql`
    INSERT INTO admin_users (id, username, password_hash, must_change_password)
    VALUES (${id}, 'admin', ${passwordHash}, true)
    ON CONFLICT (username) DO NOTHING
    RETURNING id, username
  `;

  if (inserted.length > 0) {
    console.log(`Seeded admin user '${inserted[0].username}' (id: ${inserted[0].id}).`);
  } else {
    console.log("Admin user 'admin' already exists. No changes made.");
  }
} catch (err) {
  console.error("Failed to seed admin user:", err instanceof Error ? err.name : "UnknownError");
  process.exitCode = 1;
} finally {
  await sql.end();
}
