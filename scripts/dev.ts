export {}

const server = Bun.spawn(['bun', '--watch', 'server/index.ts'], {
  env: {
    ...Bun.env,
    HERMES_UI_DEV_ORIGIN: 'http://127.0.0.1:5173',
  },
  stdout: 'inherit',
  stderr: 'inherit',
})

const vite = Bun.spawn(['bun', './node_modules/vite/bin/vite.js'], {
  env: Bun.env,
  stdout: 'inherit',
  stderr: 'inherit',
})

let stopping = false

function stopChildren(): void {
  if (stopping) return
  stopping = true
  server.kill()
  vite.kill()
}

process.on('SIGINT', stopChildren)
process.on('SIGTERM', stopChildren)

const exited = await Promise.race([
  server.exited.then((code) => ({ name: 'server', code })),
  vite.exited.then((code) => ({ name: 'vite', code })),
])

const wasStopping = stopping
stopChildren()
if (!wasStopping) {
  process.exitCode = exited.code
  console.error(`${exited.name} exited with code ${exited.code}`)
}
