"use client";

import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "../data-import/controls";
import { useReportApi } from "./use-report-api";

const MAX_BYTES = 290 * 1024;

/** Project logo printed on every report (PNG / JPEG ≤ 290 KB); frozen into each generated revision. */
export function LogoPanel({ projectId, logo, canSet }: { projectId: string; logo: string | null; canSet: boolean }) {
  const api = useReportApi(projectId);
  const [local, setLocal] = useState<string | null>(null);
  const onFile = (file: File | undefined) => {
    api.setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return api.setError("Choose a PNG or JPEG image.");
    if (file.size > MAX_BYTES) return api.setError("The image is larger than 290 KB.");
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result);
      if (await api.send("logo", { logo: dataUrl })) setLocal(dataUrl);
    };
    reader.readAsDataURL(file);
  };
  const shown = local ?? logo;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-48 items-center justify-center rounded border bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shown ? <img src={shown} alt="Project logo" className="max-h-14 max-w-44 object-contain" /> : <span className="text-xs text-muted-foreground">No project logo (project code shown)</span>}
        </div>
        {canSet && (
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm">
              <label className="cursor-pointer">
                {api.busy ? <Loader2 className="animate-spin" /> : <ImageUp />} Upload logo
                <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
            </Button>
            {shown && (
              <Button variant="ghost" size="sm" onClick={async () => (await api.send("logo", { logo: null })) && setLocal(null)}>
                <Trash2 /> Remove
              </Button>
            )}
          </div>
        )}
      </div>
      {!canSet && <p className="text-xs text-muted-foreground">Only the Planning Manager or Project Admin can change the project logo.</p>}
      <p className="text-[11px] text-muted-foreground">The company logo comes from /public/brand/company-logo.png. Existing revisions keep the logo they were generated with.</p>
      {api.error && <Notice tone="error">{api.error}</Notice>}
    </div>
  );
}
