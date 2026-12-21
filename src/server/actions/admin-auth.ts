"use server";

import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { adminUsers } from "@/db/schema";
import {
  createAdminSessionToken,
  getAdminSession,
  getSessionCookieOptions,
  PULSE_SESSION_COOKIE,
  requireAdminSession,
} from "@/server/admin/auth";
import {
  checkSharedRateLimit,
  clearSharedFailures,
  extractClientIp,
  hashIpShort,
  recordSharedFailure,
} from "@/server/rate-limit";

export interface AdminAuthActionState {
  error?: string;
}

const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_MAX_USER_FAILURES = 5;
const LOGIN_MAX_IP_FAILURES = 20;
const DUMMY_HASH =
  "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Informe a senha atual.").max(128),
    newPassword: z
      .string()
      .min(8, "A nova senha deve ter no mínimo 8 caracteres.")
      .max(128, "A nova senha deve ter no máximo 128 caracteres."),
    confirmPassword: z.string().min(1, "Confirme a nova senha.").max(128),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "A confirmação não confere com a nova senha.",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "A nova senha deve ser diferente da senha atual.",
    path: ["newPassword"],
  })
  .refine((data) => data.newPassword.trim().toLowerCase() !== "admin", {
    message: "Escolha uma senha mais forte.",
    path: ["newPassword"],
  });

export async function adminLoginAction(
  _prevState: AdminAuthActionState,
  formData: FormData,
): Promise<AdminAuthActionState> {
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: "Informe usuário e senha válidos." };
  }

  const { username, password } = parsed.data;
  const headerStore = await headers();
  const clientIp = extractClientIp(headerStore);
  const ipHash = hashIpShort(clientIp);

  const userKey = `pulse:login:${username}`;
  const ipKey = `pulse:login:ip:${ipHash}`;

  const [userLimit, ipLimit] = await Promise.all([
    checkSharedRateLimit(userKey, LOGIN_MAX_USER_FAILURES, LOGIN_WINDOW_MS),
    checkSharedRateLimit(ipKey, LOGIN_MAX_IP_FAILURES, LOGIN_WINDOW_MS),
  ]);

  if (!userLimit.allowed || !ipLimit.allowed) {
    return {
      error: "Muitas tentativas de login. Aguarde alguns minutos e tente novamente.",
    };
  }

  let adminRow:
    | {
        id: string;
        passwordHash: string;
        mustChangePassword: boolean;
        sessionVersion: number;
        active: boolean;
      }
    | undefined;

  try {
    const db = getDb();
    const rows = await db
      .select({
        id: adminUsers.id,
        passwordHash: adminUsers.passwordHash,
        mustChangePassword: adminUsers.mustChangePassword,
        sessionVersion: adminUsers.sessionVersion,
        active: adminUsers.active,
      })
      .from(adminUsers)
      .where(eq(adminUsers.username, username))
      .limit(1);

    adminRow = rows[0];
  } catch (err) {
    console.error(
      "[admin-auth] login query failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return { error: "Não foi possível validar o login no momento." };
  }

  const passwordValid = await bcrypt.compare(
    password,
    adminRow?.passwordHash ?? DUMMY_HASH,
  );

  if (!adminRow || !adminRow.active || !passwordValid) {
    await Promise.all([
      recordSharedFailure(userKey, LOGIN_WINDOW_MS),
      recordSharedFailure(ipKey, LOGIN_WINDOW_MS),
    ]);
    return { error: "Usuário ou senha inválidos." };
  }

  let token: string;
  try {
    token = createAdminSessionToken({
      aid: adminRow.id,
      ver: adminRow.sessionVersion,
    });
  } catch (err) {
    console.error(
      "[admin-auth] token creation failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return { error: "Configuração de autenticação inválida no servidor." };
  }

  const now = new Date();
  try {
    const db = getDb();
    await Promise.all([
      clearSharedFailures(userKey),
      db
        .update(adminUsers)
        .set({ lastLoginAt: now, updatedAt: now })
        .where(eq(adminUsers.id, adminRow.id)),
    ]);
  } catch (err) {
    console.error(
      "[admin-auth] login post-update failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
  }

  const cookieStore = await cookies();
  cookieStore.set(PULSE_SESSION_COOKIE, token, getSessionCookieOptions());

  redirect(adminRow.mustChangePassword ? "/trocar-senha" : "/");
}

export async function adminChangePasswordAction(
  _prevState: AdminAuthActionState,
  formData: FormData,
): Promise<AdminAuthActionState> {
  const session = await requireAdminSession({ allowPasswordChangeOnly: true });

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return { error: firstIssue?.message ?? "Dados inválidos." };
  }

  const { currentPassword, newPassword } = parsed.data;

  let adminRow: { id: string; passwordHash: string } | undefined;
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: adminUsers.id,
        passwordHash: adminUsers.passwordHash,
      })
      .from(adminUsers)
      .where(eq(adminUsers.id, session.adminId))
      .limit(1);

    adminRow = rows[0];
  } catch (err) {
    console.error(
      "[admin-auth] password lookup failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return { error: "Não foi possível atualizar a senha no momento." };
  }

  if (!adminRow) {
    return { error: "Sessão inválida." };
  }

  const currentValid = await bcrypt.compare(
    currentPassword,
    adminRow.passwordHash,
  );
  if (!currentValid) {
    return { error: "Senha atual incorreta." };
  }

  const nextHash = await bcrypt.hash(newPassword, 10);
  const now = new Date();

  let nextVersion: number;
  try {
    const db = getDb();
    const updated = await db
      .update(adminUsers)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        sessionVersion: sql`${adminUsers.sessionVersion} + 1`,
        updatedAt: now,
      })
      .where(eq(adminUsers.id, session.adminId))
      .returning({ sessionVersion: adminUsers.sessionVersion });

    if (!updated[0]) {
      return { error: "Não foi possível atualizar a senha." };
    }
    nextVersion = updated[0].sessionVersion;
  } catch (err) {
    console.error(
      "[admin-auth] password update failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return { error: "Não foi possível atualizar a senha no momento." };
  }

  const token = createAdminSessionToken({
    aid: session.adminId,
    ver: nextVersion,
  });
  const cookieStore = await cookies();
  cookieStore.set(PULSE_SESSION_COOKIE, token, getSessionCookieOptions());

  redirect("/");
}

export async function adminLogoutAction(): Promise<void> {
  const session = await getAdminSession();

  if (session) {
    try {
      const db = getDb();
      await db
        .update(adminUsers)
        .set({
          sessionVersion: sql`${adminUsers.sessionVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(adminUsers.id, session.adminId));
    } catch (err) {
      console.error(
        "[admin-auth] logout version increment failed:",
        err instanceof Error ? err.name : "UnknownError",
      );
    }
  }

  const cookieStore = await cookies();
  cookieStore.set(PULSE_SESSION_COOKIE, "", getSessionCookieOptions(0));

  redirect("/login");
}
