// Minimal .xlsx reader: raw cell values and hyperlinks of a few sheets. The file never leaves the browser whole.
const td = new TextDecoder();
const xml = s => s.replace(/&(lt|gt|quot|apos|amp|#x?[\da-f]+);/gi, (m, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e]
  || String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1))));
const attr = (tag, n) => { const m = tag.match(new RegExp(`(?:^|\\s)${n}="([^"]*)"`)); return m ? xml(m[1]) : null; };

function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('File này không phải .xlsx');
  const files = {};
  for (let i = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); i > 0; i--) {
    const n = v.getUint16(p + 28, true);
    files[td.decode(u.subarray(p + 46, p + 46 + n))] = [v.getUint16(p + 10, true), v.getUint32(p + 20, true), v.getUint32(p + 42, true)];
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async name => {
    const f = files[name]; if (!f) return '';
    const at = f[2] + 30 + v.getUint16(f[2] + 26, true) + v.getUint16(f[2] + 28, true), raw = u.subarray(at, at + f[1]);
    if (f[0] === 0) return td.decode(raw);
    return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}
const colNo = ref => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const texts = s => [...s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => xml(m[1])).join('');
const rels = s => Object.fromEntries([...s.matchAll(/<Relationship\s[^>]*>/g)].map(m => [attr(m[0], 'Id'), attr(m[0], 'Target')]));

export async function readXlsx(buf, names) {
  const file = unzip(buf);
  const [book, bookRels, sst] = await Promise.all(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'].map(file));
  const strings = [...sst.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => texts(m[1] || '')), target = rels(bookRels), out = [];
  for (const [tag] of book.matchAll(/<sheet\s[^>]*>/g)) {
    const name = attr(tag, 'name');
    if (!names.includes(name)) continue;
    const path = `xl/${target[attr(tag, 'r:id')].replace(/^\/?(xl\/)?/, '')}`, s = await file(path);
    const values = [], links = {}, rl = rels(await file(path.replace(/([^/]+)$/, '_rels/$1.rels')));
    for (const [, a, body] of s.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (!body) continue;
      const ref = attr(a, 'r'), t = attr(a, 't'), raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const val = t === 'inlineStr' ? texts(body) : raw == null ? '' : t === 's' ? strings[+raw] : t === 'b' ? raw === '1' : t === 'str' || t === 'e' ? xml(raw) : +raw;
      (values[ref.replace(/\D/g, '') - 1] ||= [])[colNo(ref)] = val;
    }
    for (const [h] of s.matchAll(/<hyperlink\s[^>]*>/g)) {
      const ref = attr(h, 'ref').split(':')[0], url = rl[attr(h, 'r:id')];
      if (url) links[`${ref.replace(/\D/g, '') - 1}:${colNo(ref)}`] = url;
    }
    out.push({ name, values: Array.from(values, r => Array.from(r || [], c => c ?? '')), links });
  }
  return out;
}
