import axios from 'axios'

const localHosts = ['localhost', '127.0.0.1']
const isLocalApp = localHosts.includes(window.location.hostname)
const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL
const apiBaseUrl = new URL(
  configuredApiBaseUrl
    || (isLocalApp
      ? `http://${window.location.hostname}:8001/api`
      : `${window.location.origin}/api`),
)
if (isLocalApp && localHosts.includes(apiBaseUrl.hostname)) {
  apiBaseUrl.hostname = window.location.hostname
}
apiBaseUrl.pathname = apiBaseUrl.pathname.replace(/\/+/g, '/').replace(/\/$/, '')

const api = axios.create({
  baseURL: apiBaseUrl.toString().replace(/\/$/, ''),
  withCredentials: true,
})

export default api
