import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, onTestFinished, test } from 'vitest'
import { listModels, streamChat } from '../src/main/ai'

/** A local gateway answering every request with `chunks`. */
async function gateway(chunks: string[], status = 200): Promise<{ baseUrl: string; apiKey: null }> {
  const server = createServer((_request, response) => {
    response.writeHead(status)
    for (const chunk of chunks) response.write(chunk)
    response.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => void server.close())
  return { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`, apiKey: null }
}

const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`
const chat = async (chunks: string[], status?: number) => {
  const seen: string[] = []
  const text = await streamChat(await gateway(chunks, status), 'm', [{ role: 'user', content: 'hi' }], new AbortController().signal, (t) => seen.push(t))
  return { text, seen }
}

test('joins streamed deltas, wherever the chunks are cut', async () => {
  const line = `${delta('Hello')}\n\n`
  expect(await chat([line.slice(0, 9), line.slice(9), `${delta(' world')}\n\ndata: [DONE]\n\n`])).toEqual({ text: 'Hello world', seen: ['Hello', ' world'] })
})

test('keeps the last delta when the stream ends without a newline', async () => {
  expect((await chat([`${delta('a')}\n\n${delta('b')}`])).text).toBe('ab')
})

test('surfaces errors sent inside the stream, empty answers and HTTP errors', async () => {
  await expect(chat([`${delta('a')}\n\ndata: {"error":{"message":"out of memory"}}\n\n`])).rejects.toThrow('out of memory')
  await expect(chat(['data: [DONE]\n\n'])).rejects.toThrow('empty response')
  await expect(chat(['bad key'], 401)).rejects.toThrow('returned 401: bad key')
})

test('lists models, and explains a URL that is not a model API', async () => {
  expect(await listModels(await gateway(['{"data":[{"id":"b"},{"id":"a"},{"id":3}]}']))).toEqual(['a', 'b'])
  await expect(listModels(await gateway(['<html>']))).rejects.toThrow('did not return a model list')
})
