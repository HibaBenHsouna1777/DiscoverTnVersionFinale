/** Error from one of our API routes, carrying the HTTP status and the server's message. */
export class ApiError extends Error {
  constructor(public status: number, message: string, public issues?: Record<string, string[]>) {
    super(message)
  }
}

/** Calls an API route on this site with JSON in and out; throws ApiError on a non-2xx answer. */
export async function api<T = any>(path: string, init: { method?: string; body?: unknown; headers?: HeadersInit } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: "same-origin",
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const issues = data.issues as Record<string, string[]> | undefined
    const detail = issues ? Object.entries(issues).map(([k, v]) => `${k}: ${v.join(", ")}`).join("; ") : ""
    throw new ApiError(res.status, detail || data.error || data.message || `Request failed (${res.status})`, issues)
  }
  return data as T
}
