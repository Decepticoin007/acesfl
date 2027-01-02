import { describe, expect, it } from 'vitest'
import { readTextLimited } from '../api/_lib/http.js'

function streamResponse(chunks: string[]) {
  const encoder = new TextEncoder()
  return {
    headers: { get: () => null },
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    }),
  }
}

describe('readTextLimited', () => {
  it('reassembles chunked stream text', async () => {
    const res = streamResponse(['{"a":', '1,"b":', '2}'])
    await expect(readTextLimited(res as any)).resolves.toBe('{"a":1,"b":2}')
  })

  it('rejects a body that exceeds maxBytes', async () => {
    const res = streamResponse(['xxxxx'])
    await expect(readTextLimited(res as any, 4)).rejects.toThrow('Upstream response too large')
  })

  it('rejects when content-length declares more than maxBytes', async () => {
    const res = { headers: { get: () => '9999' }, body: null }
    await expect(readTextLimited(res as any, 10)).rejects.toThrow('Upstream response too large')
  })

  it('falls back to response.text() when body is missing', async () => {
    const res = { headers: { get: () => null }, text: async () => '{"x":1}' }
    await expect(readTextLimited(res as any)).resolves.toBe('{"x":1}')
  })
})
