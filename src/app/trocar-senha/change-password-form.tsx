"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import {
  adminChangePasswordAction,
  type AdminAuthActionState,
} from "@/server/actions/admin-auth";

const initialState: AdminAuthActionState = {};

export function ChangePasswordForm() {
  const [state, formAction, isPending] = useActionState(
    adminChangePasswordAction,
    initialState,
  );

  return (
    <form action={formAction} aria-busy={isPending} className="space-y-4">
      <Field label="Senha atual" htmlFor="currentPassword">
        <Input
          id="currentPassword"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          maxLength={128}
        />
      </Field>

      <Field
        label="Nova senha"
        htmlFor="newPassword"
        hint="Mínimo de 8 caracteres."
      >
        <Input
          id="newPassword"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
        />
      </Field>

      <Field label="Confirmar nova senha" htmlFor="confirmPassword">
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
        />
      </Field>

      {state.error ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--text-out)]/30 bg-[var(--text-out)]/10 px-3 py-2 text-sm text-[var(--text-out)]"
        >
          {state.error}
        </div>
      ) : null}

      <SubmitButton
        variant="primary"
        className="w-full"
        pendingLabel="Salvando..."
      >
        Atualizar senha
      </SubmitButton>
    </form>
  );
}
