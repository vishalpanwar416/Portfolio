import { api } from './data'

jest.mock('./firebase', () => ({ auth: { currentUser: { getIdToken: async () => 't' } }, db: {}, SITES_COLLECTION: 'vp_sites', JOBS_COLLECTION: 'vp_jobs' }))
jest.mock('firebase/firestore', () => ({ collection: () => ({}), doc: () => ({}), onSnapshot: () => () => {}, setDoc: async () => {}, deleteDoc: async () => {} }))

const realFetch = global.fetch
afterEach(() => { global.fetch = realFetch })
const tick = () => new Promise((r) => setTimeout(r, 5))

test('at most 6 calls run at once, and a `first` call goes ahead of the queue', async () => {
  const open = []
  const started = []
  global.fetch = jest.fn((url) => { started.push(url); return new Promise((r) => open.push(() => r({ ok: true, status: 200, json: async () => ({ url }) }))) })
  const all = Array.from({ length: 9 }, (_, i) => api(`/${i}`))
  await tick()
  expect(started.length).toBe(6)
  all.push(api('/now', { first: true }))
  await tick()
  open.shift()()
  await tick()
  expect(started[6]).toBe('/now')
  while (open.length) { open.shift()(); await tick() }
  expect((await Promise.all(all)).length).toBe(10)
})

test('a call the server had no room for is sent again; other errors are not', async () => {
  let n = 0
  global.fetch = jest.fn(async () => { n += 1; return n === 1 ? { ok: false, status: 429, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ n }) } })
  expect(await api('/x')).toEqual({ n: 2 })
  global.fetch = jest.fn(async () => ({ ok: false, status: 502, json: async () => ({ error: 'bad' }) }))
  await expect(api('/y')).rejects.toThrow('bad')
  expect(global.fetch).toHaveBeenCalledTimes(1)
})
