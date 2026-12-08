"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { requestPasswordReset } from "@/lib/auth/actions";
import {
  requestResetSchema,
  type RequestResetInput,
} from "@/lib/validations/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ResetPasswordForm() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RequestResetInput>({ resolver: zodResolver(requestResetSchema) });

  const onSubmit = (values: RequestResetInput) => {
    setError(null);
    startTransition(async () => {
      const result = await requestPasswordReset(values);
      if (result.ok) setSent(true);
      else setError(result.error.message);
    });
  };

  if (sent) {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-md bg-success/10 px-3 py-2 text-sm text-success">
          Bila email tersebut terdaftar, tautan reset sudah dikirim. Periksa
          kotak masuk (dan folder spam) Anda.
        </p>
        <Button asChild variant="outline" className="w-full">
          <Link href="/login">Kembali masuk</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="nama@email.com"
          {...register("email")}
          aria-invalid={!!errors.email}
        />
        {errors.email && (
          <p role="alert" className="text-xs text-danger">{errors.email.message}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Mengirim…" : "Kirim tautan reset"}
      </Button>
      <p className="text-center text-sm">
        <Link href="/login" className="text-action underline-offset-4 hover:underline">
          Kembali masuk
        </Link>
      </p>
    </form>
  );
}
