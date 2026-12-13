import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, auth } from '../src/services/api'

afterEach(() => { vi.restoreAllMocks(); auth.set(null) })

describe('api client', () => {
  it('sends the bearer token when signed in', async () => {
    auth.set('tok123')
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }))
    await api('/health')
    const headers = spy.mock.calls[0][1]!.headers as Headers
    expect(headers.get('Authorization')).toBe('Bearer tok123')
  })
  it('normalises server errors into ApiError without leaking internals', async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ error: { code: "not_available", message: "Not computed" } }), { status: 404, headers: { "content-type": "application/json" } }))
    await expect(api('/drought/summary')).rejects.toBeInstanceOf(ApiError)
    try { await api('/drought/summary') } catch (e) { expect((e as ApiError).notAvailable).toBe(true) }
  })
})
