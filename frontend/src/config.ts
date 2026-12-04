/** Backend base URL. Set VITE_API_URL in frontend/.env to point elsewhere. */
export const API_URL = (import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");

/** WebSocket URL for the live transcript, derived from API_URL. */
export const WS_URL = `${API_URL.replace(/^http/, "ws")}/ws`;
