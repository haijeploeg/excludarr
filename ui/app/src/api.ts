export type Json = Record<string, any>;
export type ConfigDocument = {
  data: Json;
  secrets: Record<string, { configured: boolean; source: string }>;
  revision: string;
};
let csrf = "";
export function setCsrf(value: string) {
  csrf = value;
}
export async function api(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
) {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // An expired session (or a server restart) sends the app back to sign-in.
  if (response.status === 401 && !path.startsWith("/auth")) location.reload();
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.detail || "Request failed. Please try again.");
  return data;
}
