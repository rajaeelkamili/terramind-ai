// Thin typed fetch client. Errors are normalised to ApiError with the server's safe message.

const TOKEN_KEY = 'tm.token'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
  get notAvailable() {
    return this.status === 404 && this.code === 'not_available'
  }
}

export const auth = {
  get token() {
    return localStorage.getItem(TOKEN_KEY)
  },
  set(token: string | null) {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
    window.dispatchEvent(new Event('tm-auth'))
  },
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const tok = auth.token
  if (tok) headers.set('Authorization', `Bearer ${tok}`)
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, { ...init, headers })
  } catch {
    throw new ApiError(0, 'network', 'The API is unreachable. Is the backend running?')
  }
  if (!res.ok) {
    let code = `http_${res.status}`
    let message = res.statusText || 'Request failed'
    try {
      const body = await res.json()
      code = body?.error?.code ?? code
      message = body?.error?.message ?? message
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 401 && tok) auth.set(null)
    throw new ApiError(res.status, code, message)
  }
  return (await res.json()) as T
}

export const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) })
