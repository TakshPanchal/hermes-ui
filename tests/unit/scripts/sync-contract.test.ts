import { describe, expect, it } from 'vitest'
import { vendorContract } from '../../../scripts/sync-contract'

describe('vendorContract', () => {
  it('adds the immutable source header and preserves the generated source byte-for-byte after it', () => {
    const source = 'export interface Contract {\n  value: string\n}\n'

    expect(vendorContract(source, 'a428f5344f7')).toBe(
      '// Vendored from hermes-agent apps/shared/src/gateway-contract.generated.ts @ a428f5344f7. Do not edit; run `bun run sync-contract`.\n\n' +
        source,
    )
  })

  it('refuses generated sources containing an import declaration', () => {
    expect(() => vendorContract('import type { Value } from "./value"\n', 'a428f5344f7')).toThrow(
      'contract source contains imports',
    )
  })
  it('refuses generated sources containing a re-export declaration', () => {
    expect(() => vendorContract('export type { Value } from "./value"\n', 'a428f5344f7')).toThrow(
      'contract source contains imports',
    )
  })
})
