import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recommendLocal, recommendModels } from '../src/core/modelRecommendations'
import { cloudCatalog } from '../src/runner/cloud'
import { parseCatalog } from '../src/runner/modelCatalog'

test('Renamed Codex models use provider descriptions and visible priority without exposing CLI internals', () => {
  const visible = { visibility: 'list', description: 'Most capable' }
  const raw = JSON.stringify({
    identity: 'private-account',
    fetched_at: new Date().toISOString(),
    models: [
      { ...visible, slug: 'hidden', visibility: 'hide' },
      { ...visible, slug: 'sk-secret' },
      { ...visible, slug: '--invalid' },
      { ...visible, slug: 'private/path' },
      { ...visible, slug: 'quartz', priority: 2 },
      { ...visible, slug: 'opal', priority: 1, base_instructions: 'private' },
      { ...visible, slug: 'opal', priority: 1 },
      { ...visible, slug: 'pearl', description: 'Everyday work' },
      { ...visible, slug: 'jade', description: 'Affordable for simple tasks' },
      { ...visible, slug: 'unranked', description: '' },
    ],
  })
  assert.deepEqual(parseCatalog('codex', raw, true), {
    models: ['opal', 'quartz', 'pearl', 'jade', 'unranked'],
    recommendations: { high: 'opal', regular: 'pearl', low: 'jade' },
  })
  assert.equal(
    parseCatalog('codex', JSON.stringify({ ...JSON.parse(raw), fetched_at: '2004-01-01' }), true),
    undefined,
  )
})

test('Claude metadata accepts only the matched initialization response and supported aliases', () => {
  const reply = (request_id: string, models: object[]) =>
    JSON.stringify({
      type: 'control_response',
      response: { request_id, subtype: 'success', response: { models, account: 'private' } },
    })
  const raw = [
    reply('unknown', [{ value: 'private' }]),
    reply('models', [
      { value: 'default', resolvedModel: 'alpha' },
      { value: 'alpha[1m]', resolvedModel: 'alpha', description: 'For the hardest tasks' },
      { value: 'beta', description: 'Balanced' },
      { value: 'hidden', disabled: true },
      { value: 'gamma', description: 'Fastest for quick answers' },
      { value: '--bad' },
    ]),
  ].join('\n')
  assert.deepEqual(parseCatalog('claude', raw), {
    models: ['alpha', 'beta', 'gamma'],
    recommendations: { high: 'alpha', regular: 'beta', low: 'gamma' },
  })
})

test('Unranked models, missing classes, variants and same-size local installs are not fabricated', () => {
  assert.deepEqual(recommendModels([{ id: 'mystery' }]), {})
  assert.deepEqual(recommendModels([{ id: 'claude-sonnet-7' }]), { regular: 'claude-sonnet-7' })
  assert.deepEqual(recommendModels([{ id: 'gpt-10' }, { id: 'gpt-10-mini' }, { id: 'gpt-10-nano' }]), {
    high: 'gpt-10',
    regular: 'gpt-10-mini',
    low: 'gpt-10-nano',
  })
  const local = [12, 1, 4].map((bytes) => ({ model: `custom:${bytes}@digest`, bytes }))
  assert.deepEqual(recommendLocal(local), {
    high: local[0].model,
    regular: local[2].model,
    low: local[1].model,
  })
  assert.deepEqual(recommendLocal([]), {})
  assert.deepEqual(recommendLocal([local[0], local[0]]), { regular: local[0].model })
})

test('API model discovery accepts new generations and text families, filters unsupported modes and ignores retired entries', async (t) => {
  const list = [
    { id: 'gpt-8.2-night', description: 'Most capable for difficult tasks' },
    { id: 'gpt-8.3-orbit', description: 'Balanced performance' },
    { id: 'gpt-8-dawn', description: 'Fastest responses' },
    { id: 'gpt-8.3-audio' },
    { id: 'gpt-8.3-cyber' },
    { id: 'claude-spring-7-8', description: 'Best for everyday tasks' },
    { id: 'claude-fall-7-8', lifecycle: 'retired' },
    { id: 'claude-winter-7-8', capabilities: { structured_outputs: { supported: false } } },
  ]
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(init.method, 'GET')
    assert.equal(init.body, undefined)
    return Response.json({ data: list })
  })
  const signal = new AbortController().signal
  assert.deepEqual(await cloudCatalog('openai', 'fixture', signal), {
    models: ['gpt-8.2-night', 'gpt-8.3-orbit', 'gpt-8-dawn'],
    recommendations: { high: 'gpt-8.2-night', regular: 'gpt-8.3-orbit', low: 'gpt-8-dawn' },
  })
  assert.deepEqual(await cloudCatalog('anthropic', 'fixture', signal), {
    models: ['claude-spring-7-8'],
    recommendations: { regular: 'claude-spring-7-8' },
  })
})
