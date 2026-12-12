import {readFile,writeFile} from 'node:fs/promises';
const html=await readFile(new URL('./dist/index.html',import.meta.url),'utf8');
await writeFile(new URL('./dist/private-reader.html',import.meta.url),html.replace('name="robots" content="index, follow"','name="robots" content="noindex, nofollow"'));
