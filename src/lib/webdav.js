// WebDAV request bodies and a small parser for OpenCloud's multistatus
// answers. The sandbox has DOMParser, but the unit tests run in Node, and the
// answers are simple enough for a tolerant regex parser that ignores which
// namespace prefixes the server picked.

import { baseName, hrefToPath } from './paths.js';

const PROPS = `<d:prop>
  <d:displayname/><d:getcontentlength/><d:getcontenttype/><d:getlastmodified/><d:resourcetype/><d:getetag/>
  <oc:name/><oc:fileid/><oc:size/><oc:permissions/><oc:privatelink/>
</d:prop>`;

const NS = 'xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"';

export const PROPFIND_BODY = `<?xml version="1.0" encoding="UTF-8"?>
<d:propfind ${NS}>${PROPS}</d:propfind>`;

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** A KQL pattern matching names that contain `text`. */
export function likePattern(text) {
  // A double quote is written twice inside a quoted KQL value.
  return `name:"*${String(text).replace(/"/g, '""')}*"`;
}

/**
 * A REPORT body for OpenCloud's search service. `recent` asks for every file
 * by name; the caller sorts the answer by modification time.
 */
export function searchBody({ query = '', recent = false, limit = 50 } = {}) {
  const pattern = recent ? 'name:*' : likePattern(query);
  const n = Math.max(1, Math.min(200, Number(limit) || 50));
  return `<?xml version="1.0" encoding="utf-8"?>
<oc:search-files ${NS}>
${PROPS}
<oc:search><oc:pattern>${xmlEscape(pattern)}</oc:pattern><oc:limit>${n}</oc:limit></oc:search>
</oc:search-files>`;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

function blocks(xml, local) {
  // <x:local ...> ... </x:local>, any or no prefix. \1 is empty without one.
  const re = new RegExp(`<([A-Za-z][\\w.-]*:)?${local}\\b[^>]*>([\\s\\S]*?)</\\1${local}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(xml))) out.push(m[2]);
  return out;
}

function first(xml, local) {
  return blocks(xml, local)[0];
}

/** The properties inside one <prop> element, by local name. */
function parseProps(xml) {
  const props = {};
  const re = /<(?:[A-Za-z][\w.-]*:)?([A-Za-z][\w.-]*)\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z][\w.-]*:)?\1>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const [, name, inner] = m;
    props[name] = inner === undefined ? '' : inner;
  }
  return props;
}

/**
 * The responses of a multistatus document: `{ href, props }`, where props
 * holds the raw inner XML of each property that came back with status 200.
 */
export function parseMultistatus(xml) {
  const out = [];
  for (const response of blocks(String(xml ?? ''), 'response')) {
    const href = decodeXml((first(response, 'href') ?? '').trim());
    const props = {};
    for (const propstat of blocks(response, 'propstat')) {
      const status = first(propstat, 'status') ?? '';
      if (!/\s2\d\d\b/.test(status)) continue;
      const prop = first(propstat, 'prop');
      if (prop !== undefined) Object.assign(props, parseProps(prop));
    }
    out.push({ href, props });
  }
  return out;
}

/** A file or folder as the plugin uses it. */
export function toEntry({ href, props }, spaceId) {
  const path = hrefToPath(href, spaceId);
  if (path === null) return null;
  const isFolder = /<(?:[\w.-]+:)?collection\b/.test(props.resourcetype ?? '');
  const sizeRaw = props.size ?? props.getcontentlength;
  const size = Number(sizeRaw);
  const modified = Date.parse(decodeXml(props.getlastmodified ?? ''));
  const displayName = decodeXml(props.name ?? props.displayname ?? '').trim();
  return {
    path,
    name: baseName(path) || displayName || '',
    isFolder,
    size: Number.isFinite(size) && sizeRaw !== '' ? size : 0,
    type: isFolder ? '' : (decodeXml(props.getcontenttype ?? '') || 'application/octet-stream'),
    modified: Number.isFinite(modified) ? modified : 0,
    fileId: props.fileid ? decodeXml(props.fileid) : '',
    privateLink: props.privatelink ? decodeXml(props.privatelink) : '',
    permissions: props.permissions ? decodeXml(props.permissions) : '',
    etag: props.getetag ? decodeXml(props.getetag).replace(/"/g, '') : '',
  };
}

/** Folders first, then by name in the user's language. */
export function sortEntries(entries, locale) {
  const collator = new Intl.Collator(locale || undefined, { numeric: true, sensitivity: 'base' });
  return [...entries].sort((a, b) => (a.isFolder === b.isFolder ? collator.compare(a.name, b.name) : a.isFolder ? -1 : 1));
}
