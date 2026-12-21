"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import {
  adminLoginAction,
  type AdminAuthActionState,
} from "@/server/actions/admin-auth";

const initialState: AdminAuthActionState = {};

export function LoginForm() {
  const [state, formAction, isPending] = useActionState(
    adminLoginAction,
    initialState,
  );

  return (
    <form action={formAction} aria-busy={isPending} className="space-y-4">
      <Field label="Usuário" htmlFor="username">
        <Input
          id="username"
          name="username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          required
          maxLength={64}
          placeholder="admin"
        />
      </Field>

      <Field label="Senha" htmlFor="password">
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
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
        pendingLabel="Entrando..."
      >
        Entrar
      </SubmitButton>
    </form>
  );
}
