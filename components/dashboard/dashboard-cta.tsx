"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SetupGuide } from "@/components/setup-guide";

/** CTA "Tetap Semangat!" → dialog panduan 3 langkah (A2 §2.3). */
export function DashboardCta() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)} className="shrink-0">
        Panduan 3 langkah
      </Button>
      <Modal title="Tetap Semangat!" open={open} onClose={() => setOpen(false)}>
        <SetupGuide />
      </Modal>
    </>
  );
}
