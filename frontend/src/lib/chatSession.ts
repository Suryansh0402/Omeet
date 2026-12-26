import { API_BASE_URL } from "./api";

export const SESSION_KEY = "omeet_session_token";
export const SESSION_EXPIRED = "omeet-session-expired";

export async function chatFetch(url: string, init: RequestInit = {}) {
  const token = localStorage.getItem(SESSION_KEY);
  const headers = new Headers(init.headers);
  headers.delete("x-user-id");
  if (token) headers.set("Authorization", "Bearer " + token);
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401 && token === localStorage.getItem(SESSION_KEY)) {
    window.dispatchEvent(new Event(SESSION_EXPIRED));
  }
  return response;
}

export function revokeSession() {
  const token = localStorage.getItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  if (token) {
    void fetch(API_BASE_URL + "/api/users/logout", {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      keepalive: true,
    }).catch(() => console.warn("Could not revoke the session on the server."));
  }
}
