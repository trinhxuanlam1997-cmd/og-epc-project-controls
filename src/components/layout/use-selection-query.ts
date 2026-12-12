"use client";

import { useSearchParams } from "next/navigation";
import { DATE_PARAM, PROJECT_PARAM } from "@/lib/navigation/selection";

/** Current project/date query string (only the selection params) to carry across module links. */
export function useSelectionQuery(): string {
  const searchParams = useSearchParams();
  const params = new URLSearchParams();
  const project = searchParams.get(PROJECT_PARAM);
  const date = searchParams.get(DATE_PARAM);
  if (project) params.set(PROJECT_PARAM, project);
  if (date) params.set(DATE_PARAM, date);
  const query = params.toString();
  return query ? `?${query}` : "";
}
