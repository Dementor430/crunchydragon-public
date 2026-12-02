import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import * as esbuild from 'esbuild';

const OUTPUT_DIRECTORY = 'dist';

const moduleEntryPoints = [
  {out: 'service_worker', in: 'src/background/service_worker.ts'},
  {out: 'popup', in: 'src/popup/popup.ts'},
  {out: 'preview', in: 'src/preview/preview.ts'},
];

const contentScriptEntryPoints = [
  {out: 'page_listener', in: 'src/capture/page_listener.ts'},
  {out: 'relay', in: 'src/capture/relay.ts'},
];

const staticFiles = [
  ['src/popup/popup.html', 'popup.html'],
  ['src/preview/preview.html', 'preview.html'],
  ['src/ui/style.css', 'style.css'],
];

const sharedOptions = {
  bundle: true,
  outdir: OUTPUT_DIRECTORY,
  target: 'chrome116',
  legalComments: 'none',
  logLevel: 'info',
};

async function writeManifest() {
  const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
  const packageInfo = JSON.parse(await readFile('package.json', 'utf8'));
  manifest.version = packageInfo.version;
  await writeFile(
    `${OUTPUT_DIRECTORY}/manifest.json`,
    JSON.stringify(manifest, null, 2) + '\n',
  );
}

async function build() {
  await rm(OUTPUT_DIRECTORY, {recursive: true, force: true});
  await mkdir(OUTPUT_DIRECTORY, {recursive: true});
  await esbuild.build({
    ...sharedOptions,
    entryPoints: moduleEntryPoints.filter(entry => existsSync(entry.in)),
    format: 'esm',
  });
  const contentScripts = contentScriptEntryPoints.filter(entry =>
    existsSync(entry.in),
  );
  if (contentScripts.length > 0) {
    await esbuild.build({
      ...sharedOptions,
      entryPoints: contentScripts,
      format: 'iife',
    });
  }
  for (const [source, target] of staticFiles) {
    if (existsSync(source)) {
      await cp(source, `${OUTPUT_DIRECTORY}/${target}`);
    }
  }
  await writeManifest();
}

await build();
