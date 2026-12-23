"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody } from "@/components/ui/panel";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg py-12">
      <Panel>
        <PanelBody className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-danger/15 text-danger">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h2 className="text-sm font-semibold text-ink">Unable to load workspace view</h2>
          <p className="text-xs text-muted-ink">
            {error.message || "An unexpected error occurred while contacting PostgreSQL."}
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={reset}>
            Try again
          </Button>
        </PanelBody>
      </Panel>
    </div>
  );
}
