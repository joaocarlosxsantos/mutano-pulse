"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminSession } from "@/server/admin/auth";
import {
  createMcpToken,
  revokeMcpToken,
} from "@/server/mcp/tokens";

const DEFAULT_TOKEN_NAME = "Token MCP";

const createSchema = z.object({
  name: z
    .string()
    .trim()
    .max(80, "Use no máximo 80 caracteres.")
    .transform((value) => value || DEFAULT_TOKEN_NAME),
});

const revokeSchema = z.object({
  tokenId: z.string().regex(/^mcptok_[0-9a-f]{24}$/, "Token inválido."),
});

export type McpTokenActionResult =
  | { ok: true; token: string; name: string }
  | { ok: true; revokedId: string }
  | { ok: false; error: string };

export async function createMcpTokenAction(
  formData: FormData,
): Promise<McpTokenActionResult> {
  const session = await requireAdminSession();

  const parsed = createSchema.safeParse({
    name: formData.get("name") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  try {
    const created = await createMcpToken({
      name: parsed.data.name,
      createdByAdminId: session.adminId,
    });
    revalidatePath("/configuracoes");
    return { ok: true, token: created.token, name: created.name };
  } catch (err) {
    console.error(
      "[mcp-tokens] create failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return { ok: false, error: "Não foi possível gerar o token agora." };
  }
}

export async function revokeMcpTokenAction(
  formData: FormData,
): Promise<McpTokenActionResult> {
  await requireAdminSession();

  const parsed = revokeSchema.safeParse({
    tokenId: formData.get("tokenId") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  try {
    const revoked = await revokeMcpToken(parsed.data.tokenId);
    if (!revoked) {
      return { ok: false, error: "Token não encontrado ou já revogado." };
    }
    revalidatePath("/configuracoes");
    return { ok: true, revokedId: parsed.data.tokenId };
  } catch (err) {
    console.error(
      "[mcp-tokens] revoke failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return { ok: false, error: "Não foi possível revogar o token agora." };
  }
}
