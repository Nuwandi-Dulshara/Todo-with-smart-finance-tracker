import { useEffect, useState } from "react";
import { apiRequest, formatApiErrorDetail } from "../../lib/dashboardApi";

export type Page<T> = { items: T[]; total: number; page: number; size: number };
export type Option = { id: number; name: string; type: string | null };
export type Options = {
  categories: Option[]; accounts: Option[]; payment_methods: Option[];
  task_categories: Option[]; currencies: string[]; triggers: string[];
  actions: string[]; conditions: string[];
};
export type Action = { kind: string; record_id?: number | null; fields: Record<string, unknown> };

export const apiBase = (import.meta.env?.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");
export const aiRequest = <T,>(path: string, method = "GET", body?: unknown) =>
  apiRequest<T>(`/ai${path}`, { method, body, timeoutMs: 85_000 });

export async function uploadScan<T>(file: File): Promise<T> {
  const data = new FormData();
  data.append("file", file);
  const response = await fetch(`${apiBase}/ai/scans`, {
    method: "POST", credentials: "include", body: data, signal: AbortSignal.timeout(165_000),
  });
  const payload: unknown = await response.json();
  if (!response.ok) throw new Error(formatApiErrorDetail(payload, "Could not upload the document."));
  return payload as T;
}

export function query(filters: Record<string, string | number>) {
  const parameters = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== "") parameters.set(key, String(value));
  });
  return `?${parameters}`;
}

export function useResource<T>(path: string, revision = 0, request = aiRequest) {
  const [state, setState] = useState<{ path: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    let active = true;
    request<T>(path).then(
      data => { if (active) setState({ path, revision, data }); },
      error => { if (active) setState({ path, revision, error: errorMessage(error) }); },
    );
    return () => { active = false; };
  }, [path, revision, request]);
  const current = path && state?.path === path && state.revision === revision ? state : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(path && !current) };
}

export function useOperation() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function run(work: () => Promise<void>, success = "") {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await work();
      setNotice(success);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  return { pending, error, notice, run };
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "The request could not be completed.";

export const human = (value: string) =>
  value.replaceAll("_", " ").replace(/^./, char => char.toUpperCase());

export const timestamp = (value?: string | null) => value ? new Date(
  /Z$|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`,
).toLocaleString() : "—";

