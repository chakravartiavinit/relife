// Fails when manifest.json and package.json disagree on the extension version (CI runs it; the store reads the manifest).
import { readFileSync } from 'node:fs'

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')).version
const manifest = read('manifest.json')
const pkg = read('package.json')
if (!manifest || manifest !== pkg) {
  console.error(`apps/extension: manifest.json ${manifest} != package.json ${pkg}`)
  process.exit(1)
}
console.log(`apps/extension ${manifest}`)
