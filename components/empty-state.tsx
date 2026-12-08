import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

/** Empty state generik (UX_SPEC §6: setiap layar punya state kosong). */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-2 p-6">
        <h2 className="text-base font-semibold text-navy">{title}</h2>
        <p className="text-sm text-ink-muted">{description}</p>
        {action ? <div className="mt-2">{action}</div> : null}
      </CardContent>
    </Card>
  );
}
