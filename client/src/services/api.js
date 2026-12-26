import axios from "axios";

// One shared Axios instance for every API call in the app.
//
// baseURL examples:
//   local development (no .env file): "/api"                     -> the Vite proxy forwards it to Express
//   production: "https://your-api-host.com/api"                  -> VITE_API_URL is set at build time
const api = axios.create({
  baseURL: `${import.meta.env.VITE_API_URL || ""}/api`,
  timeout: 10000,
});

export function getSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem("fan"));
    if (typeof session?.token === "string" && session.token && session.user)
      return session;
  } catch {
    // Malformed storage is not a valid session.
  }
  return null;
}
export function saveSession(session) {
  if (session) sessionStorage.setItem("fan", JSON.stringify(session));
  else sessionStorage.removeItem("fan");
}
api.interceptors.request.use((config) => {
  const session = getSession();
  if (session && !["/auth/login", "/auth/signup"].includes(config.url))
    config.headers.set("Authorization", "Bearer " + session.token);
  return config;
});
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const current = getSession();
    // Ignore delayed rejections from an earlier login.
    if (
      error.response?.status === 401 &&
      current &&
      error.config?.headers?.get("Authorization") === "Bearer " + current.token
    ) {
      saveSession(null);
      window.dispatchEvent(new Event("fan-session-invalid"));
    }
    return Promise.reject(error);
  },
);
export default api;
