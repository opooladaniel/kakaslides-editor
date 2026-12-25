/*
 * electron-builder "afterPack" step (Windows only).
 *
 * The speech-to-text engine (onnxruntime) needs Microsoft's Visual C++ runtime. A computer that has
 * never had it installed could not make captions, so the five files it asks for are copied into the
 * app: next to the engine, and next to the app's .exe. Windows looks in both places before it looks
 * in its own folders, so the app no longer depends on what the computer happens to have installed.
 *
 * The files come from the computer that builds the installer (they are part of the "Microsoft Visual
 * C++ Redistributable", which Microsoft allows apps to ship with them). They are not kept in this
 * repository. If they are missing here, install the redistributable (x64) and build again:
 * https://aka.ms/vs/17/release/vc_redist.x64.exe
 */
const fs = require('fs')
const path = require('path')

const RUNTIME = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll']

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
  const missing = RUNTIME.filter((n) => !fs.existsSync(path.join(system32, n)))
  if (missing.length)
    throw new Error(
      `The Visual C++ runtime is not installed on this computer (${missing.join(', ')} not found in ${system32}). ` +
        'Install the Microsoft Visual C++ Redistributable (x64) and build again.'
    )
  const engine = path.join(context.appOutDir, 'resources', 'app.asar.unpacked', 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6', 'win32', 'x64')
  if (!fs.existsSync(engine)) throw new Error(`The speech engine is not where it is expected: ${engine}`)
  for (const dir of [engine, context.appOutDir]) for (const n of RUNTIME) fs.copyFileSync(path.join(system32, n), path.join(dir, n))
  console.log(`  • Visual C++ runtime copied into the app (${RUNTIME.length} files, next to the speech engine and the .exe)`)
}
