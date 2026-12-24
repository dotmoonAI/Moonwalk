// Everything Moonwalk can say has to be in the Portuguese dictionary. Also run by the Windows build.
import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const source = read('../ui/words.js');
const PORTUGUESE = new Function(`${source.slice(source.indexOf('const PORTUGUESE'), source.indexOf('/** The lines English'))}return PORTUGUESE`)();
const missing = [], need = (where, words) => { if (!Object.hasOwn(PORTUGUESE, words)) missing.push(`${where}: ${words}`); };

// The page. These are the same in both.
const same = new Set(['Moonwalk', 'Pallow', 'Manilla', 'Something', 'So', 'thing', 'Full Moon', 'Ctrl', 'Shift', 'EN', 'PT', 'English', 'Português']);
const phone = read('../../android/app/src/main/assets/phone.js');
const page = read('../ui/index.html').replace(/<title>.*?<\/title>/, '') + [...phone.matchAll(/make\(([`'])(.*?)\1\)/gs)].map(m => m[2]).join('\n');
for (const [, words] of page.matchAll(/>([^<>]*\p{L}[^<>]*)</gu)) if (!same.has(words.trim())) need('index.html', words.trim());
for (const [, words] of page.matchAll(/(?:aria-label|title)="([^"]+)"/g)) if (!same.has(words)) need('index.html', words);

// The interface: whatever goes through t().
const ui = read('../ui/ui.js');
for (const [, inside] of ui.matchAll(/\bt\(((?:'[^']*'|[^()']|\([^()]*\))*)\)/g)) for (const [, words] of inside.matchAll(/'([A-Z{][^']*)'/g)) need('ui.js', words);
// Anything shown without it.
for (const [, words] of ui.matchAll(/(?:textContent|placeholder|ariaLabel) = '([A-Z][^']+)'/g)) missing.push(`ui.js, not translated: ${words}`);

// The app and the server. Their {} may hold anything.
const plain = s => s.replace(/\$?\{[^}]*\}|\$\w+/g, '{}').replace('“{}”', '{}');
const shaped = Object.keys(PORTUGUESE).filter(k => k.includes('{}')).map(k => k.split('{}')[0]);
for (const file of ['agent', 'safety', 'net', 'main', 'memory', 'ear', 'desktop', 'update', 'watch', 'os/windows', 'os/linux']) {
  const code = read(`../src/${file}.rs`).split('#[cfg(test)]')[0];
  for (const [, words] of code.matchAll(/(?:Err\(|return |\{ (?="[^"]* )|ok_or\(|map_err\(\|_\| |Some\(|=> |unwrap_or\()(?:format!\()?"([A-Z][^"\n]*)"/g)) if (!/^(SOFTWARE|GET )/.test(words)) need(`${file}.rs`, plain(words));
}
need('phone.js', /#p-memory \.by'\)\.textContent = '([^']+)'/.exec(phone)[1]);
for (const file of ['Agent', 'Live', 'Memory', 'Moon', 'Net', 'Page', 'Phone', 'Safety', 'Watch']) {
  const code = read(`../../android/app/src/main/kotlin/com/dotmoon/moonwalk/${file}.kt`);
  const said = [...code.matchAll(/(?:Problem\(|return |false to |\?: )"([A-Z][^"\n]*)"/g)];
  if (file === 'Safety') said.push(...code.split('fun question')[1].split('\n    }')[0].matchAll(/"([A-Z][^"]*)"/g));
  if (file === 'Agent') said.push(...code.split('fun label')[1].split('/** Whether')[0].matchAll(/(?:->|if \([^)]*\)\)|else) "([A-Z][^"]*ing\b[^"]*)"/g));
  for (const [, words] of said) if (!shaped.some(s => s && !words.includes('$') && words.startsWith(s))) need(`${file}.kt`, plain(words));
}
for (const [, , words] of read('../../supabase/functions/moonwalk/index.ts').matchAll(/(?:Problem\(\d+, |return |\? |: )(['`])([A-Z][^'`\n]* [^'`\n]*[.!?])\1/g)) if (!/^(POST only|There’s nothing here|Nothing to remember|I can’t talk live|The server is missing its GEMINI)/.test(words)) need('the server', plain(words));

if (missing.length) { console.error(`Not in Portuguese:\n${[...new Set(missing)].join('\n')}`); process.exit(1); }
console.log(`Portuguese: all ${Object.keys(PORTUGUESE).length} pieces are there.`);
