// Zero-cost Vercel Serverless Function proxy for the official public FPL API.
// Paired with vercel.json rewrite: /api/fpl/(.*) -> /api/fpl?path=$1
import { applyCors, checkRateLimitAsync, fetchFplWithRetry, handleOptions, readTextLimited, rejectUnknownQuery } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { ALLOWED_PREFIXES } from './_lib/fplPaths.js'

const QUERY_ALLOWLIST = new Set(['event', 'page_standings'])
const REQUEST_QUERY_ALLOWLIST = new Set(['path', 'event', 'page_standings'])

function buildQueryString(rest) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(rest || {})) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item))
    } else if (value !== undefined && value !== null) {
      params.append(key, String(value))
    }
  }
  return params.toString()
}

export default async function handler(req, res) {
  applyCors(res, req)
  if (handleOptions(req, res)) return
  // Rate limit before any other work so non-GET probing costs a bucket too.
  if (await checkRateLimitAsync(req, res, 'fpl')) return
  if (rejectUnknownQuery(req, res, REQUEST_QUERY_ALLOWLIST)) return
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const { path = '', ...rest } = req.query || {}
  const rawPath = Array.isArray(path) ? path.join('/') : String(path)
  const cleanPath = rawPath.replace(/^\/+/, '')

  // Reject empty, path traversal, scheme injection, backslash, and any percent-encoding
  // (decoded once). Double-encoded payloads like %252e%252e become %2e%2e after one decode.
  let decodedOnce = cleanPath
  try {
    decodedOnce = decodeURIComponent(cleanPath)
  } catch {
    // invalid percent-encoding -> reject
    return res.status(400).json({ error: 'Invalid FPL path' })
  }

  if (
    !decodedOnce ||
    decodedOnce.includes('..') ||
    decodedOnce.includes('://') ||
    decodedOnce.includes('\\') ||
    decodedOnce.includes('%')
  ) {
    return res.status(400).json({ error: 'Invalid FPL path' })
  }

  // Validate the decoded form and use THAT same string for the allowlist and
  // the upstream fetch — checking one string and forwarding another leaves a
  // gap for encoded-but-legal paths.
  const normalizedPath = decodedOnce.endsWith('/') ? decodedOnce : `${decodedOnce}/`
  if (!ALLOWED_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix))) {
    return res.status(403).json({ error: 'Endpoint not allowed' })
  }

  const filteredRest = Object.fromEntries(
    Object.entries(rest || {}).filter(([key]) => QUERY_ALLOWLIST.has(key))
  )
  const subPath = buildQueryString(filteredRest) ? `${normalizedPath}?${buildQueryString(filteredRest)}` : normalizedPath

  try {
    const upstream = await fetchFplWithRetry(subPath, {
      timeoutMs: 4000,
      retries: 1,
      retryDelayMs: 200,
    })
    const data = await readTextLimited(upstream, 2_000_000)
    const isLive =
      normalizedPath.startsWith('event/') ||
      normalizedPath.startsWith('fixtures/') ||
      normalizedPath.includes('/live/')

    // H3: successful FPL data endpoints are JSON; never forward a non-JSON
    // body as JSON.
    if (upstream.ok) {
      const contentType = upstream.headers?.get?.('content-type') || ''
      if (contentType && !contentType.includes('json')) {
        res.setHeader('Cache-Control', 'no-store')
        return res.status(502).json({ error: 'Upstream FPL API returned non-JSON' })
      }
    }
    res.setHeader(
      'Cache-Control',
      !upstream.ok
        ? 'no-store'
        : isLive
        ? 'public, s-maxage=25, stale-while-revalidate=60'
        : 'public, s-maxage=120, stale-while-revalidate=300'
    )
    if (upstream.ok) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      return res.status(upstream.status).send(data)
    }
    // Non-2xx: forward the status, but never label a non-JSON body (HTML
    // error pages) as application/json — parse real JSON errors through,
    // replace anything else with a structured error.
    try {
      return res.status(upstream.status).json(JSON.parse(data))
    } catch {
      return res.status(upstream.status).json({ error: 'Upstream FPL API error', status: upstream.status })
    }
  } catch (err) {
    logEvent('error', 'fpl_upstream_failed', { subPath: subPath || '', message: String(err?.message || err) })
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'Upstream FPL API unavailable' })
  }
}
