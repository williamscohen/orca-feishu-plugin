// Corporate networks often terminate TLS for the Feishu/Lark account domains
// with a private root CA. Browsers trust that root through the OS store, but
// Node only trusts its bundled roots, so the SDK's `begin` request fails with
// "self signed certificate in certificate chain".
//
// Merge the OS trust store into Node's defaults once at activation. TLS
// verification stays on: this only widens the trust anchors to the ones the
// operating system already trusts. Certificate contents are never read or
// logged; only counts leave this module.
import * as tls from 'node:tls'

export interface SystemCaTrustResult {
  /** Certificates Node starts with (bundled roots plus any extra CA config). */
  default: number
  /** Certificates from the operating system trust store. */
  system: number
  /** Certificates after merging and de-duplicating. */
  total: number
  /** True only when the merged list was installed. */
  installed: boolean
}

/** The subset of `node:tls` this module needs (newer than the declared @types). */
export interface TlsCaApi {
  getCACertificates?: (type: 'default' | 'system') => string[]
  setDefaultCACertificates?: (certs: string[]) => void
}

function readCertificates(api: TlsCaApi, type: 'default' | 'system'): string[] {
  const get = api.getCACertificates
  if (typeof get !== 'function') throw new Error('getCACertificates unavailable')
  const certificates = get.call(api, type)
  if (!Array.isArray(certificates)) throw new Error('getCACertificates returned no list')
  // Only keep usable strings. Never inspect the PEM bodies.
  return certificates.filter((certificate): certificate is string => typeof certificate === 'string' && certificate !== '')
}

/**
 * Adds the operating system's root certificates to Node's default CA list.
 * A missing API, an unavailable system store, or a failed install is reported
 * through `installed: false`; this function never throws and never weakens
 * certificate verification.
 */
export function installSystemCaTrust(api?: TlsCaApi): SystemCaTrustResult {
  const result: SystemCaTrustResult = { default: 0, system: 0, total: 0, installed: false }
  try {
    const tlsApi = api ?? (tls as unknown as TlsCaApi)
    if (
      typeof tlsApi.getCACertificates !== 'function' ||
      typeof tlsApi.setDefaultCACertificates !== 'function'
    ) {
      return result
    }
    const defaults = readCertificates(tlsApi, 'default')
    const system = readCertificates(tlsApi, 'system')
    const merged = [...new Set([...defaults, ...system])]
    result.default = defaults.length
    result.system = system.length
    result.total = merged.length
    if (merged.length === 0) return result
    // One call, after both reads: a throw during the reads leaves the
    // process-wide defaults untouched.
    tlsApi.setDefaultCACertificates(merged)
    result.installed = true
  } catch {
    result.installed = false
  }
  return result
}
