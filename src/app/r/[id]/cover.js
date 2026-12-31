// A small picture of a finished page, for the list of reports. The browser draws it from the page itself:
// everything inside an SVG has to be in the file, so styles and pictures are copied into it.

// Only the pictures of this report go in. Any text of the page can name another address of this website, and the browser would fetch it with the rights of the reader.
export const ownFiles = (html, report) => [...new Set(html.match(new RegExp(`/api/reports/${report}/resources/[\\w.!~*%-]+`, 'g')))].filter(url => new URL(url, 'http://x').pathname === url);

export async function takeCover(page, width, height, report) {
  const inline = async url => { const blob = await (await fetch(url)).blob(); return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); }); };
  const copy = page.cloneNode(true);
  copy.style.transform = 'none';
  // Nobody can look into the frame of a custom visual from here, so it gives a picture of itself. Whatever that holds, it is only ever used as a picture.
  const frames = await Promise.all([...page.querySelectorAll('iframe')].map(f => f.picture?.()));
  copy.querySelectorAll('iframe').forEach((f, i) => { const image = document.createElement('img'); image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(frames[i] ?? '<svg xmlns="http://www.w3.org/2000/svg"/>'); image.style.cssText = f.style.cssText; f.replaceWith(image); });
  let html = new XMLSerializer().serializeToString(copy);
  for (const url of ownFiles(html, report)) html = html.replaceAll(url, await inline(url));
  const css = [...document.styleSheets].flatMap(s => [...s.cssRules]).map(r => r.cssText).join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style='font:${getComputedStyle(document.body).font.replaceAll("'", '"')}'><style>${css} * { scrollbar-width: none !important; }</style>${html}</div></foreignObject></svg>`;
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 800; canvas.height = Math.round(800 * height / width);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise(ok => canvas.toBlob(ok, 'image/webp', 0.86));
}
