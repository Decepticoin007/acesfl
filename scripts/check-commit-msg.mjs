// CI guard: commit messages must never contain skip-ci tokens.
// GitHub and Vercel ignore pushes carrying these tokens, silently dropping
// the push (see the token list below).
const FORBIDDEN = [
  '[skip ci]',
  '[ci skip]',
  '[no ci]',
  '[skip actions]',
  '[actions skip]',
]

const message = process.argv[2] ?? (await import('node:fs')).readFileSync(0, 'utf8')

for (const token of FORBIDDEN) {
  if (message.includes(token)) {
    console.error(`Commit message contains forbidden token: ${token}`)
    process.exit(1)
  }
}
