import { readFile } from 'node:fs/promises';

const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export async function androidPrivacyPage() {
  const source = new URL('../src/lib/android-privacy.json', import.meta.url);
  const { version, date, contact, locales } = JSON.parse(await readFile(source, 'utf8'));
  const languages = Object.entries(locales);
  const nav = languages
    .map(([lang, item]) => `<a lang="${lang}" href="#${lang}">${escape(item.name)}</a>`)
    .join('\n');
  const sections = languages.map(([lang, item]) => {
    const deletionId = lang === 'ja' ? 'delete' : 'delete-' + lang;
    const deletion = item.sections.find(([, , anchor]) => anchor === 'delete');
    if (!deletion) throw Error('Missing deletion instructions for ' + lang);
    const body = item.sections
      .map(([heading, text, anchor]) => {
        const id = anchor === 'delete' ? ` id="${deletionId}"` : '';
        return `<h3${id}>${escape(heading)}</h3>\n<p>${escape(text)}</p>`;
      })
      .join('\n');
    return `<article id="${lang}" lang="${lang}">
<h2>${escape(item.title)}</h2>
<small>TrueFav · Android ${escape(version)} · ${escape(date)}</small>
<p><a href="#${deletionId}">${escape(deletion[0])}</a></p>
${body}
<p><a href="mailto:${escape(contact)}">${escape(contact)}</a></p>
<a href="#top">↑ ${escape(item.name)} · Languages</a>
</article>`;
  });
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>TrueFav Android ｜ プライバシーポリシー / Privacy policy</title>
<style>
:root { color-scheme: light dark; --bg:#fffcf8; --ink:#322724; --accent:#953b22; --line:#e9dcd3 }
@media(prefers-color-scheme:dark){:root{--bg:#211c1a;--ink:#f9ede3;--accent:#ffb898;--line:#51443e}}
body{max-width:42rem;margin:auto;padding:2rem 6vw;background:var(--bg);color:var(--ink);font:1rem/1.85 system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.4;letter-spacing:-.02em}
h3[id]{scroll-margin-top:1rem}
h1{font-size:1.75rem;margin:0} h2{margin:.3rem 0} h3{font-size:1.1rem;margin:1.7rem 0 .4rem}
nav{display:flex;gap:.2rem 1.25rem;flex-wrap:wrap;margin:1.2rem 0}
nav a{padding:.45rem 0}
a{color:var(--accent);text-underline-offset:.25em}
article{padding:1.5rem 0 2.5rem;border-top:1px solid var(--line)}
p{margin:.5rem 0 1.05rem}
</style>
</head>
<body id="top">
<header><h1>TrueFav · Android</h1><nav aria-label="Language">${nav}</nav></header>
<main>
${sections.join('\n')}
</main>
</body>
</html>
`;
}
