// OAuth 2.1 for the MCP server, so ChatGPT can connect (server/mcp.mjs). ChatGPT's custom connectors sign in with
// OAuth only: they have no field for a bearer token. This module is the authorization server it needs:
//
//   - /.well-known/oauth-protected-resource   the MCP resource, pointing at this server as the authorization server
//   - /.well-known/oauth-authorization-server the endpoints below (RFC 8414)
//   - POST /oauth/register                    dynamic client registration (DCR), redirects limited to OpenAI's hosts
//   - GET  /oauth/authorize                   the trusted page's consent screen (server/consent.mjs `authorize`)
//   - POST /oauth/token                       authorization code + PKCE S256, and refresh tokens (rotated on use)
//
// The access token it issues is an ordinary api_tokens row named 'ChatGPT' with the same scopes as Claude's
// ('extensions', plus 'planner' when the person ticks the box), so the MCP server and Settings need no special case.
import crypto from 'node:crypto'
import { and, eq, gt, isNull, lt } from 'drizzle-orm'
import { oauthClients, oauthCodes, oauthRefreshTokens } from './db/schema.js'
import { CHATGPT_TOKEN, TRUST_HEADERS, isDocumentNavigation } from './consent.mjs'
import { sha256 } from './auth.mjs'

const CODE_TTL = 10 * 60000
const REFRESH_TTL = 90 * 86400000
const SCOPES = ['extensions', 'planner']

/** ChatGPT's redirects (chatgpt.com, chat.openai.com, …), plus loopback for trying the flow locally. */
function safeRedirect(value) {
  try {
    const u = new URL(value)
    if (u.protocol === 'https:') return /(^|\.)(chatgpt\.com|openai\.com)$/i.test(u.hostname)
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  } catch { return false }
}
const cleanName = (s) => String(s ?? '').replace(/[^\w .()'&:-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'ChatGPT'
const b64url = (b) => Buffer.from(b).toString('base64url')

function formOf(raw) {
  if (!raw) return {}
  try { return JSON.parse(raw) } catch { return Object.fromEntries(new URLSearchParams(raw)) }
}

export function createMcpOAuth({ db, auth, log = () => {}, secureFor = () => false, appUrl = '' }) {
  const origin = (req) => appUrl || `${secureFor(req) ? 'https' : 'http'}://${req.headers.host}`
  const mcpUrl = (req) => `${origin(req)}/mcp`
  const json = (send, res, status, body, headers = {}) => send(res, status, body, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
  const oauthError = (send, res, status, error, description) => json(send, res, status, { error, ...(description ? { error_description: description } : {}) })

  function resourceMetadata(req) {
    return {
      resource: mcpUrl(req),
      authorization_servers: [origin(req)],
      scopes_supported: SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: 'Life Console',
      resource_documentation: `${origin(req)}/plugins/sdk`,
    }
  }
  function authorizationServerMetadata(req) {
    const o = origin(req)
    return {
      issuer: o,
      authorization_endpoint: `${o}/oauth/authorize`,
      token_endpoint: `${o}/oauth/token`,
      registration_endpoint: `${o}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: SCOPES,
      service_documentation: `${o}/plugins/sdk`,
    }
  }

  async function clientOf(id) {
    if (!id || typeof id !== 'string' || id.length > 200) return null
    return (await db.select().from(oauthClients).where(eq(oauthClients.id, id)).limit(1))[0] ?? null
  }

  /** POST /oauth/register: ChatGPT registers a client id for this connection (DCR). */
  async function register(req, send) {
    const raw = await req.body
    const b = formOf(raw)
    const redirects = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String).slice(0, 5) : []
    if (!redirects.length || redirects.length > 5 || !redirects.every(safeRedirect)) {
      return oauthError(send, req.res, 400, 'invalid_redirect_uri', 'redirect_uris must be https URLs on chatgpt.com or openai.com')
    }
    const method = b.token_endpoint_auth_method === 'client_secret_post' ? 'client_secret_post' : 'none'
    const id = `lcc_${crypto.randomBytes(18).toString('base64url')}`
    const secret = method === 'none' ? null : crypto.randomBytes(32).toString('base64url')
    const name = cleanName(b.client_name)
    await db.insert(oauthClients).values({ id, name, redirectUris: redirects, clientSecretHash: secret ? sha256(secret) : null })
    log(`[mcp-oauth] registered client ${id.slice(0, 12)} (${name})`)
    return json(send, req.res, 201, {
      client_id: id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      redirect_uris: redirects,
      token_endpoint_auth_method: method,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: name,
      scope: SCOPES.join(' '),
    })
  }

  /** GET /oauth/authorize: validate the request, then show the trusted page's consent screen. */
  async function authorize(req, url, consent) {
    // the nonce on the page must never be readable by an extension's fetch: only a real page load, like /trust
    if (!isDocumentNavigation(req)) return { status: 403, html: '<h1>Open this page directly</h1><p>ChatGPT opens it in a tab of its own when you add the connector.</p>' }
    const p = {
      clientId: url.searchParams.get('client_id') ?? '',
      redirectUri: url.searchParams.get('redirect_uri') ?? '',
      responseType: url.searchParams.get('response_type') ?? '',
      state: url.searchParams.get('state') ?? '',
      codeChallenge: url.searchParams.get('code_challenge') ?? '',
      method: url.searchParams.get('code_challenge_method') ?? '',
      resource: url.searchParams.get('resource') ?? '',
    }
    const client = await clientOf(p.clientId)
    if (!client || !client.redirectUris.includes(p.redirectUri)) {
      return { status: 400, html: `<h1>Unknown app</h1><p>This sign-in link isn't from an app registered with this Life Console server.</p>` }
    }
    if (p.responseType !== 'code') return redirectError(p.redirectUri, p.state, 'unsupported_response_type', 'Life Console supports the authorization code flow only')
    if (!p.codeChallenge || p.method !== 'S256') return redirectError(p.redirectUri, p.state, 'invalid_request', 'PKCE with S256 is required')
    return consent.authorize(req, client, p)
  }

  /** POST /oauth/token: exchange a code (with its PKCE verifier), or rotate a refresh token. */
  async function token(req, send) {
    const b = formOf(await req.body)
    const basic = /^Basic\s+(\S+)$/i.exec(req.headers.authorization || '')?.[1]
    if (basic) {
      const [id, secret] = Buffer.from(basic, 'base64').toString('utf8').split(':')
      b.client_id ||= id
      b.client_secret ||= secret
    }
    const client = await clientOf(String(b.client_id ?? ''))
    if (!client) return oauthError(send, req.res, 401, 'invalid_client', 'Unknown client')
    if (client.clientSecretHash && (!b.client_secret || sha256(String(b.client_secret)) !== client.clientSecretHash)) {
      return oauthError(send, req.res, 401, 'invalid_client', 'Wrong client secret')
    }
    if (b.grant_type === 'refresh_token') return refresh(req, send, b, client)
    if (b.grant_type !== 'authorization_code') return oauthError(send, req.res, 400, 'unsupported_grant_type')
    const code = String(b.code ?? '')
    if (!code) return oauthError(send, req.res, 400, 'invalid_request', 'code is required')
    const [row] = await db.select().from(oauthCodes).where(and(eq(oauthCodes.codeHash, sha256(code)), isNull(oauthCodes.usedAt))).limit(1)
    if (!row || row.expiresAt < new Date()) return oauthError(send, req.res, 400, 'invalid_grant', 'The code expired; connect again from ChatGPT')
    if (row.clientId !== client.id || row.redirectUri !== b.redirect_uri) return oauthError(send, req.res, 400, 'invalid_grant', 'The code is for another app or redirect')
    const verifier = String(b.code_verifier ?? '')
    if (!pkceOk(verifier, row.codeChallenge)) return oauthError(send, req.res, 400, 'invalid_grant', 'PKCE check failed')
    const used = await db.update(oauthCodes).set({ usedAt: new Date() })
      .where(and(eq(oauthCodes.codeHash, row.codeHash), isNull(oauthCodes.usedAt))).returning({ id: oauthCodes.codeHash })
    if (!used.length) return oauthError(send, req.res, 400, 'invalid_grant', 'The code was already used')
    return issue(send, req, row.userId, client.id, row.scope)
  }

  function pkceOk(verifier, challenge) {
    try { return crypto.timingSafeEqual(Buffer.from(b64url(crypto.createHash('sha256').update(verifier).digest())), Buffer.from(String(challenge))) } catch { return false }
  }

  async function refresh(req, send, b, client) {
    const value = String(b.refresh_token ?? '')
    if (!value) return oauthError(send, req.res, 400, 'invalid_request', 'refresh_token is required')
    const [row] = await db.select().from(oauthRefreshTokens).where(and(eq(oauthRefreshTokens.tokenHash, sha256(value)), isNull(oauthRefreshTokens.usedAt))).limit(1)
    if (!row || row.expiresAt < new Date()) return oauthError(send, req.res, 400, 'invalid_grant', 'The refresh token expired; connect again from ChatGPT')
    if (row.clientId !== client.id) return oauthError(send, req.res, 400, 'invalid_grant', 'The refresh token is for another app')
    const used = await db.update(oauthRefreshTokens).set({ usedAt: new Date() })
      .where(and(eq(oauthRefreshTokens.tokenHash, row.tokenHash), isNull(oauthRefreshTokens.usedAt))).returning({ id: oauthRefreshTokens.tokenHash })
    if (!used.length) return oauthError(send, req.res, 400, 'invalid_grant', 'The refresh token was already used')
    // follow the person's current choice in Settings, so turning planner access off isn't undone by a refresh
    const planner = await auth.hasTokenScope(row.userId, CHATGPT_TOKEN, 'planner')
    const scope = planner === null ? row.scope : planner ? 'extensions planner' : 'extensions'
    return issue(send, req, row.userId, client.id, scope)
  }

  /** One access token (an ordinary api_tokens row, named ChatGPT) + one refresh token, rotated on use. */
  async function issue(send, req, userId, clientId, scope) {
    const access = await auth.replaceApiToken(userId, CHATGPT_TOKEN, scope)
    const token = `lcor_${crypto.randomBytes(32).toString('base64url')}`
    await db.insert(oauthRefreshTokens).values({
      tokenHash: sha256(token), userId, clientId, scope, expiresAt: new Date(Date.now() + REFRESH_TTL),
    })
    // cheap housekeeping: expired codes and refresh tokens don't pile up (never fail the token over it)
    try {
      await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, new Date(Date.now() - 86400000)))
      await db.delete(oauthRefreshTokens).where(lt(oauthRefreshTokens.expiresAt, new Date(Date.now() - 86400000)))
    } catch { /* next token tries again */ }
    log(`[mcp-oauth] chatgpt token issued for ${userId.slice(0, 8)}`)
    return json(send, req.res, 200, {
      access_token: access, token_type: 'Bearer', expires_in: 86400,
      refresh_token: token, scope,
    })
  }

  /** What consent.mjs calls once the person confirms: make the code and return ChatGPT's redirect. */
  async function authorizeRedirect(userId, a, planner) {
    const code = `lcoa_${crypto.randomBytes(32).toString('base64url')}`
    const scope = planner ? 'extensions planner' : 'extensions'
    await db.insert(oauthCodes).values({
      codeHash: sha256(code), userId, clientId: a.clientId, redirectUri: a.redirectUri,
      codeChallenge: a.codeChallenge, scope, expiresAt: new Date(Date.now() + CODE_TTL),
    })
    const u = new URL(a.redirectUri)
    u.searchParams.set('code', code)
    if (a.state) u.searchParams.set('state', a.state)
    return u.toString()
  }

  /** Settings → Claude & AI agents: is ChatGPT connected, and may it see the planner. */
  async function status(userId) {
    const t = (await auth.listScopedTokens(userId, 'extensions')).find((x) => x.name === CHATGPT_TOKEN)
    const [r] = await db.select().from(oauthRefreshTokens)
      .where(and(eq(oauthRefreshTokens.userId, userId), isNull(oauthRefreshTokens.usedAt), gt(oauthRefreshTokens.expiresAt, new Date()))).limit(1)
    return {
      connected: !!t || !!r,
      planner: t ? t.scopes.includes('planner') : !!(r && r.scope.split(' ').includes('planner')),
      lastUsedAt: t?.lastUsedAt ?? null,
      since: t?.createdAt ?? r?.createdAt ?? null,
    }
  }

  /** Disconnect: the access token, its refresh tokens and any codes not yet exchanged. */
  async function disconnect(userId) {
    await auth.removeApiToken(userId, CHATGPT_TOKEN)
    await db.delete(oauthRefreshTokens).where(eq(oauthRefreshTokens.userId, userId))
    await db.delete(oauthCodes).where(eq(oauthCodes.userId, userId))
  }

  function redirectError(redirectUri, state, error, description) {
    const u = new URL(redirectUri)
    u.searchParams.set('error', error)
    if (description) u.searchParams.set('error_description', description)
    if (state) u.searchParams.set('state', state)
    return { status: 303, html: '', headers: { Location: u.toString() } }
  }

  /** True when this module answered the request. */
  async function handle(req, res, url, { send, readRaw, consent }) {
    const p = url.pathname
    if (req.method === 'GET' && (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp')) {
      json(send, res, 200, resourceMetadata(req))
      return true
    }
    if (req.method === 'GET' && (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/openid-configuration')) {
      json(send, res, 200, authorizationServerMetadata(req))
      return true
    }
    if (p === '/oauth/register' && req.method === 'POST') {
      req.body = readRaw(req, 64 * 1024)
      req.res = res
      await register(req, send)
      return true
    }
    if (p === '/oauth/authorize' && req.method === 'GET') {
      const out = await authorize(req, url, consent)
      if (out) {
        res.writeHead(out.status ?? 200, { ...TRUST_HEADERS, ...(out.headers ?? {}) })
        res.end(out.html)
      }
      return true
    }
    if (p === '/oauth/token' && req.method === 'POST') {
      req.body = readRaw(req, 64 * 1024)
      req.res = res
      await token(req, send)
      return true
    }
    return false
  }

  return { handle, status, disconnect, authorizeRedirect, resourceMetadata, authorizationServerMetadata, clientOf, mcpUrl }
}
