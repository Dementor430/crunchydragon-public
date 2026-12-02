import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import {join, relative} from 'node:path';
import {zipSync} from 'fflate';

const BUILD_DIRECTORY = 'dist';
const RELEASE_DIRECTORY = 'release';
const FOLDER_INSIDE_ZIP = 'crunchydragon';
const EXTRA_FILES = [['docs/INSTALL.md', 'INSTALL.md']];

async function listFiles(directory) {
  const entries = await readdir(directory, {withFileTypes: true});
  const nested = await Promise.all(
    entries.map(entry => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listFiles(path) : [path];
    }),
  );
  return nested.flat();
}

async function readOptional(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function zipBuild() {
  const packageInfo = JSON.parse(await readFile('package.json', 'utf8'));
  const archive = {};
  for (const path of await listFiles(BUILD_DIRECTORY)) {
    const nameInZip = relative(BUILD_DIRECTORY, path).split('\\').join('/');
    archive[`${FOLDER_INSIDE_ZIP}/${nameInZip}`] = await readFile(path);
  }
  for (const [source, nameInZip] of EXTRA_FILES) {
    const content = await readOptional(source);
    if (content) {
      archive[`${FOLDER_INSIDE_ZIP}/${nameInZip}`] = content;
    }
  }
  await mkdir(RELEASE_DIRECTORY, {recursive: true});
  const zipPath = `${RELEASE_DIRECTORY}/crunchydragon-${packageInfo.version}.zip`;
  await writeFile(zipPath, zipSync(archive, {level: 9}));
  console.log(`${zipPath}: ${Object.keys(archive).length} files`);
}

await zipBuild();
