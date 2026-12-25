// A small, safe Markdown renderer for event playbooks.
// It builds DOM nodes and never uses innerHTML, so text in a playbook cannot run code.
// Supports: # to ### headings, paragraphs, - bullets, 1. numbered lists,
// **bold**, `code` and [text](https://link).

import { safeUrl } from './deadlines.js';

const INLINE = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))/g;

export function renderInline(text, doc = document) {
  const frag = doc.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) frag.append(doc.createTextNode(text.slice(last, m.index)));
    if (m[2] !== undefined) {
      const b = doc.createElement('strong');
      b.textContent = m[2];
      frag.append(b);
    } else if (m[4] !== undefined) {
      const c = doc.createElement('code');
      c.textContent = m[4];
      frag.append(c);
    } else {
      const url = safeUrl(m[7]);
      if (url) {
        const a = doc.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = m[6];
        frag.append(a);
      } else {
        frag.append(doc.createTextNode(m[6]));
      }
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(doc.createTextNode(text.slice(last)));
  return frag;
}

export function renderMarkdown(source, doc = document) {
  const root = doc.createElement('div');
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  let para = [];
  let list = null;

  const flushPara = () => {
    if (!para.length) return;
    const p = doc.createElement('p');
    p.append(renderInline(para.join(' '), doc));
    root.append(p);
    para = [];
  };
  const closeList = () => {
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+\.\s+(.*)$/.exec(line);

    if (!line.trim()) {
      flushPara();
      closeList();
    } else if (heading) {
      flushPara();
      closeList();
      // Playbook headings start at h2 because the page title is h1.
      const h = doc.createElement(`h${Math.min(heading[1].length + 1, 4)}`);
      h.append(renderInline(heading[2], doc));
      root.append(h);
    } else if (bullet || numbered) {
      flushPara();
      const tag = bullet ? 'ul' : 'ol';
      if (!list || list.tagName.toLowerCase() !== tag) {
        list = doc.createElement(tag);
        root.append(list);
      }
      const li = doc.createElement('li');
      li.append(renderInline((bullet || numbered)[1], doc));
      list.append(li);
    } else {
      closeList();
      para.push(line.trim());
    }
  }
  flushPara();
  return root;
}
