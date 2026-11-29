import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const HEADER = '// Vendored from hermes-agent apps/shared/src/gateway-contract.generated.ts @ '

export function vendorContract(source: string, sha: string): string {
  if (/^\s*import\b|^\s*export\b[^\n]*\bfrom\s*['"]/m.test(source)) {
    throw new Error('contract source contains imports')
  }

  return `${HEADER}${sha}. Do not edit; run \`bun run sync-contract\`.\n\n${source}`
}

if (import.meta.main) {
  const agentDir = process.env.HERMES_AGENT_DIR ?? join(homedir(), '.hermes', 'hermes-agent')
  const sourcePath = join(agentDir, 'apps/shared/src/gateway-contract.generated.ts')
  const shaResult = Bun.spawnSync(['git', '-C', agentDir, 'rev-parse', 'HEAD'])

  if (shaResult.exitCode !== 0) {
    throw new Error(new TextDecoder().decode(shaResult.stderr).trim() || 'could not resolve Hermes Agent commit')
  }

  const sha = new TextDecoder().decode(shaResult.stdout).trim()
  const source = await readFile(sourcePath, 'utf8')
  const destination = 'src/gateway/contract.ts'

  await mkdir('src/gateway', { recursive: true })
  await writeFile(destination, vendorContract(source, sha))
  console.log(`contract.ts synced @ ${sha}`)
}
