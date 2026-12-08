"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { createWorkspace } from "@/modules/workspace/actions";
import {
  createWorkspaceSchema,
  type CreateWorkspaceInput,
} from "@/lib/validations/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function WorkspaceSetupForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateWorkspaceInput>({
    resolver: zodResolver(createWorkspaceSchema),
  });

  const onSubmit = (values: CreateWorkspaceInput) => {
    setError(null);
    startTransition(async () => {
      const result = await createWorkspace(values);
      if (result.ok) {
        // Langkah 1 selesai → lanjut ke Profil Calon (langkah 2 dari 3).
        router.push("/profil");
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="name">Nama workspace</Label>
        <Input
          id="name"
          autoComplete="off"
          placeholder="cth. Desa Sukamaju"
          {...register("name")}
          aria-invalid={!!errors.name}
        />
        {errors.name && (
          <p role="alert" className="text-xs text-danger">{errors.name.message}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="desa">Nama desa (opsional)</Label>
        <Input
          id="desa"
          autoComplete="off"
          placeholder="cth. Sukamaju"
          {...register("desa")}
          aria-invalid={!!errors.desa}
        />
        {errors.desa && (
          <p role="alert" className="text-xs text-danger">{errors.desa.message}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Membuat…" : "Buat workspace"}
      </Button>
    </form>
  );
}
