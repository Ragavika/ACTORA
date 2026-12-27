import axios from 'axios'

const apiBaseUrl = new URL(
  import.meta.env.VITE_API_BASE_URL || `http://${window.location.hostname}:8001/api`,
)
const localHosts = ['localhost', '127.0.0.1']
if (localHosts.includes(window.location.hostname) && localHosts.includes(apiBaseUrl.hostname)) {
  apiBaseUrl.hostname = window.location.hostname
}
apiBaseUrl.pathname = apiBaseUrl.pathname.replace(/\/+/g, '/').replace(/\/$/, '')

const api = axios.create({
  baseURL: apiBaseUrl.toString().replace(/\/$/, ''),
  withCredentials: true,
})

export default api
