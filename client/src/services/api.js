import axios from 'axios';

// One shared Axios instance for every API call in the app.
//
// baseURL examples:
//   local development (no .env file): "/api"                     -> the Vite proxy forwards it to Express
//   production: "https://your-api-host.com/api"                  -> VITE_API_URL is set at build time
const api = axios.create({
  baseURL: `${import.meta.env.VITE_API_URL || ''}/api`,
  timeout: 10000,
});

api.interceptors.request.use(config => {
  const session = JSON.parse(sessionStorage.getItem('fan') || 'null')
  if (session) config.headers.Authorization = 'Bearer ' + session.token
  return config
})
export default api;
