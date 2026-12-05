// Test helper: lets Node load the mobile app's TypeScript files, which import each other without a file extension
// ("./form"). Register it with: require('node:module').register('./ts-resolve-hooks.mjs', pathToFileURL(__filename))
import path from 'node:path';

export async function resolve(specifier, context, nextResolve) {
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && path.extname(specifier) === '') {
    try {
      return await nextResolve(`${specifier}.ts`, context);
    } catch {
      // not a .ts file: fall through to the normal lookup
    }
  }
  return nextResolve(specifier, context);
}
