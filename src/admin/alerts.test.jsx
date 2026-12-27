import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AlertsView from './AlertsView'
import NotificationBell from './NotificationBell'

jest.mock('./firebase', () => ({ auth: { currentUser: { getIdToken: async () => 't' } }, db: {}, SITES_COLLECTION: 'vp_sites', JOBS_COLLECTION: 'vp_jobs' }))

const alertsFrom = (from, n) => Array.from({ length: n }, (_, i) => ({ id: `a${from + i}`, title: `Alert ${from + i}`, message: `Alert ${from + i}`, severity: 'info', at: Date.now() - (from + i) * 60e3 }))
const historyCalls = () => global.fetch.mock.calls.map(([url]) => String(url)).filter((u) => u.includes('history=1'))
const realFetch = global.fetch

afterEach(() => { global.fetch = realFetch; jest.restoreAllMocks() })

test('the bell asks for 25 alerts, and switching tabs reloads only a stale list', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ items: alertsFrom(0, 25) }) }))
  render(<NotificationBell go={() => {}} />)
  await waitFor(() => expect(screen.getByLabelText('25 new notifications')).toBeTruthy())
  expect(historyCalls()).toEqual(['/api/admin/notify?history=1&limit=25'])

  const switchBack = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await switchBack()
  await switchBack()
  expect(historyCalls()).toHaveLength(1)

  const later = Date.now() + 121e3
  jest.spyOn(Date, 'now').mockReturnValue(later)
  await switchBack()
  await switchBack()
  expect(historyCalls()).toHaveLength(2)
})

test('the Alerts page loads a page at a time and older ones on request', async () => {
  global.fetch = jest.fn(async (url) => ({
    ok: true, status: 200,
    json: async () => (!String(url).includes('history=1') ? {} : String(url).includes('after=') ? { items: alertsFrom(100, 5), next: null, keepDays: 120 } : { items: alertsFrom(0, 100), next: '123_a99', keepDays: 120 }),
  }))
  render(<AlertsView data={{ projects: [], docs: {}, checks: {}, integrations: { data: {} }, domains: {}, supabase: {}, apps: {}, payments: {}, vercel: [] }} go={() => {}} />)
  await waitFor(() => expect(screen.getByText('History · 100+')).toBeTruthy())
  expect(screen.queryByText('Alert 104')).toBeNull()
  fireEvent.click(screen.getByText('Load older alerts'))
  await waitFor(() => expect(screen.getByText('History · 105')).toBeTruthy())
  expect(screen.getByText('Alert 104')).toBeTruthy()
  expect(screen.queryByText('Load older alerts')).toBeNull()
  expect(historyCalls()).toEqual(['/api/admin/notify?history=1&limit=100', '/api/admin/notify?history=1&limit=100&after=123_a99'])
})

test('when older alerts fail to load, the ones on screen stay and it can be retried', async () => {
  let down = true
  global.fetch = jest.fn(async (url) => {
    if (!String(url).includes('history=1')) return { ok: true, status: 200, json: async () => ({}) }
    if (!String(url).includes('after=')) return { ok: true, status: 200, json: async () => ({ items: alertsFrom(0, 100), next: '123_a99' }) }
    return down ? { ok: false, status: 502, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ items: alertsFrom(100, 5), next: null }) }
  })
  render(<AlertsView data={{ projects: [], docs: {}, checks: {}, integrations: { data: {} }, domains: {}, supabase: {}, apps: {}, payments: {}, vercel: [] }} go={() => {}} />)
  fireEvent.click(await screen.findByText('Load older alerts'))
  await screen.findByText(/Couldn't load more: HTTP 502/)
  expect(screen.getByText('Alert 99')).toBeTruthy()
  down = false
  fireEvent.click(screen.getByText('Load older alerts'))
  await screen.findByText('Alert 104')
  expect(screen.queryByText(/Couldn't load more/)).toBeNull()
})
