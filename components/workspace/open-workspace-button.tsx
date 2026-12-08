"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setActiveWorkspace } from "@/modules/workspace/actions";
import { Button } from "@/components/ui/button";

/** Tombol "Buka" — memilih workspace aktif via setActiveWorkspace (G3-R04), bukan sekadar tautan. */
export function OpenWorkspaceButton({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const r = await setActiveWorkspace({ workspace_id: workspaceId });
            if (r.ok) router.push("/dashboard");
            else setError(r.error.message);
          });
        }}
      >
        {pending ? "Membuka…" : "Buka"}
      </Button>
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}
