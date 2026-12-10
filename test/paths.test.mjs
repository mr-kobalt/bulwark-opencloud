import { describe, it, expect } from 'vitest';
import {
  normalizePath, joinPath, parentPath, baseName, breadcrumb, encodePath, davFilesUrl, davFolderUrl,
  davRootPath, hrefToPath, sanitizeFileName, uniqueName, uploadFolder, originOf,
} from '../src/lib/paths.js';

const SPACE = 'storage-users-1$abc';

describe('paths', () => {
  it('normalizes and joins paths without escaping the root', () => {
    expect(normalizePath('')).toBe('/');
    expect(normalizePath('a//b/./c/')).toBe('/a/b/c');
    expect(normalizePath('/a/../../b')).toBe('/b');
    expect(joinPath('/Attachments', '2026-10-14', 'x.pdf')).toBe('/Attachments/2026-10-14/x.pdf');
    expect(parentPath('/a/b/c')).toBe('/a/b');
    expect(parentPath('/a')).toBe('/');
    expect(baseName('/a/b c.pdf')).toBe('b c.pdf');
  });

  it('builds a breadcrumb from the root', () => {
    expect(breadcrumb('/Documents/Invoices')).toEqual([
      { name: '', path: '/' },
      { name: 'Documents', path: '/Documents' },
      { name: 'Invoices', path: '/Documents/Invoices' },
    ]);
  });

  it('encodes each segment for OpenCloud WebDAV URLs', () => {
    expect(encodePath('/Report 2026/ä#1.pdf')).toBe('/Report%202026/%C3%A4%231.pdf');
    expect(davRootPath(SPACE)).toBe('/dav/spaces/storage-users-1$abc');
    expect(davFilesUrl('https://c.example', SPACE, '/a b')).toBe('https://c.example/dav/spaces/storage-users-1%24abc/a%20b');
    expect(davFilesUrl('https://c.example', SPACE, '/')).toBe('https://c.example/dav/spaces/storage-users-1%24abc/');
    expect(davFolderUrl('https://c.example', SPACE, '/A b')).toBe('https://c.example/dav/spaces/storage-users-1%24abc/A%20b/');
  });

  it('turns hrefs back into paths, also under a sub-path and for full URLs', () => {
    expect(hrefToPath('/dav/spaces/storage-users-1$abc/Documents/Report%202026.pdf', SPACE)).toBe('/Documents/Report 2026.pdf');
    expect(hrefToPath('/cloud/dav/spaces/storage-users-1%24abc/Photos/', SPACE)).toBe('/Photos');
    expect(hrefToPath(`https://c.example/dav/spaces/${encodeURIComponent(SPACE)}/a`, SPACE)).toBe('/a');
    expect(hrefToPath('/dav/spaces/storage-users-1$abc/', SPACE)).toBe('/');
    expect(hrefToPath('/dav/spaces/storage-users-1$other/a', SPACE)).toBeNull();
    expect(hrefToPath('/dav/spaces/storage-users-1$abcx/a', SPACE)).toBeNull();
  });

  it('cleans file names', () => {
    expect(sanitizeFileName('a/b\\c:d*.pdf')).toBe('a_b_c_d_.pdf');
    expect(sanitizeFileName('..hidden')).toBe('hidden');
    expect(sanitizeFileName('   ', 'message.eml')).toBe('message.eml');
    expect(sanitizeFileName('line\nbreak.txt')).toBe('linebreak.txt');
  });

  it('picks a free name, case-insensitively', () => {
    expect(uniqueName('a.pdf', [])).toBe('a.pdf');
    expect(uniqueName('a.pdf', ['A.pdf'])).toBe('a (2).pdf');
    expect(uniqueName('a.pdf', ['a.pdf', 'a (2).pdf'])).toBe('a (3).pdf');
    expect(uniqueName('README', ['README'])).toBe('README (2)');
  });

  it('puts uploads in a dated folder only with the date layout', () => {
    const day = new Date(2026, 9, 4);
    expect(uploadFolder('Attachments', 'date', day)).toBe('/Attachments/2026-10-04');
    expect(uploadFolder('/Up/', 'flat', day)).toBe('/Up');
    expect(uploadFolder('', 'flat', day)).toBe('/Attachments');
  });

  it('reads an origin from what an admin typed', () => {
    expect(originOf('cloud.example.com/opencloud')).toBe('https://cloud.example.com');
    expect(originOf('http://localhost:18080/')).toBe('http://localhost:18080');
    expect(originOf('ftp://x')).toBeNull();
    expect(originOf('')).toBeNull();
  });
});
