const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');

const root = __dirname;
const port = Number(process.env.PORT) || 8080;
const dataDir = path.join(root, 'data');
const bookmarksFile = path.join(dataDir, 'bookmarks.json');
const categoriesFile = path.join(dataDir, 'categories.json');
const sessionTtl = 12 * 60 * 60 * 1000;
const adminPassword = process.env.BOOKMARK_PASSWORD || 'chanson';
const sessions = new Map();

if (!process.env.BOOKMARK_PASSWORD) {
  console.warn('[bookmarks] BOOKMARK_PASSWORD 未设置，使用默认密码 "chanson"，生产环境请务必修改');
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sendJSON(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var size = 0;
    var chunks = [];
    req.on('data', function (chunk) {
      size += chunk.length;
      if (size > 16384) {
        reject(new Error('请求内容过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

function readBookmarks() {
  try {
    var data = JSON.parse(fs.readFileSync(bookmarksFile, 'utf8'));
    if (!Array.isArray(data)) return [];
    return data.map(function (item) {
      var copy = Object.assign({}, item);
      if (!copy.category) copy.category = 'default';
      return copy;
    });
  } catch (e) {
    return [];
  }
}

function writeBookmarks(list) {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  var tmp = bookmarksFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmp, bookmarksFile);
}

function defaultCategories() {
  return [{ id: 'default', name: '常用' }];
}

function readCategories() {
  try {
    var data = JSON.parse(fs.readFileSync(categoriesFile, 'utf8'));
    var list = Array.isArray(data)
      ? data.filter(function (item) {
          return item && typeof item.id === 'string' && typeof item.name === 'string';
        }).map(function (item) {
          return { id: item.id, name: item.name };
        })
      : [];
    if (!list.some(function (item) { return item.id === 'default'; })) {
      list.unshift(defaultCategories()[0]);
    }
    return list;
  } catch (e) {
    return defaultCategories();
  }
}

function writeCategories(list) {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  var tmp = categoriesFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmp, categoriesFile);
}

function isPrivateIPv4(ip) {
  var parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some(function (part) { return !Number.isInteger(part) || part < 0 || part > 255; })) return true;
  var a = parts[0];
  var b = parts[1];
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0);
}

function isPrivateIPv6(ip) {
  var value = String(ip).toLowerCase().split('%')[0];
  if (value === '::' || value === '::1') return true;
  var mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return /^(fc|fd|fe[89ab])/.test(value);
}

function isPrivateAddress(address) {
  var family = net.isIP(address);
  if (family === 4) return isPrivateIPv4(address);
  if (family === 6) return isPrivateIPv6(address);
  return true;
}

async function assertPublicUrl(url) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('仅支持 http(s) 链接');
  var hostname = url.hostname.replace(/^\[/, '').replace(/\]$/, '');
  if (!hostname || hostname === 'localhost' || /\.localhost$/i.test(hostname) || /\.local$/i.test(hostname)) {
    throw new Error('不支持本地地址');
  }
  if (net.isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new Error('不支持内网地址');
    return;
  }
  var addresses = await dns.lookup(hostname, { all: true });
  if (!addresses.length || addresses.every(function (item) { return isPrivateAddress(item.address); })) {
    throw new Error('不支持内网地址');
  }
}

function browserHeaders(accept) {
  return {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Cache-Control': 'no-cache'
  };
}

function parseIconLinks(html, baseUrl) {
  var icons = [];
  var tagPattern = /<link\b[^>]*>/gi;
  var tag;
  while ((tag = tagPattern.exec(html))) {
    var relMatch = /\brel\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    var rel = relMatch ? (relMatch[2] || relMatch[3] || relMatch[4] || '') : '';
    if (!/(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/i.test(rel) && !/shortcut icon/i.test(rel)) continue;

    var hrefMatch = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    if (!hrefMatch) continue;
    var href = (hrefMatch[2] || hrefMatch[3] || hrefMatch[4] || '').trim();
    if (!href) continue;

    var score = 0;
    if (/apple-touch-icon/i.test(rel)) score += 3;
    if (/type\s*=\s*["']?image\/png/i.test(tag)) score += 2;
    if (/sizes\s*=\s*["']?[^\s"']*(32|48|64|128|192)/i.test(tag)) score += 1;
    if (/shortcut icon/i.test(rel)) score -= 1;

    try {
      var absolute = new URL(href, baseUrl);
      if (absolute.protocol === 'http:' || absolute.protocol === 'https:') {
        icons.push({ url: absolute.href, score: score });
      }
    } catch (e) {}
  }

  icons.sort(function (a, b) { return b.score - a.score; });
  return icons.map(function (item) { return item.url; });
}

async function readLimitedText(response, limit) {
  if (!response.body) return '';
  var reader = response.body.getReader();
  var decoder = new TextDecoder('utf-8');
  var text = '';
  while (text.length < limit) {
    var chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
  }
  try { await reader.cancel(); } catch (e) {}
  return text;
}

function isImageContentType(value) {
  return /^image\//i.test(value || '');
}

async function probeIcon(url, referer) {
  var parsed;
  try {
    parsed = new URL(url);
    await assertPublicUrl(parsed);
  } catch (e) {
    return '';
  }

  var headers = browserHeaders('image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8');
  if (referer) headers.Referer = referer;

  try {
    var head = await fetch(parsed.href, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
      headers: headers
    });
    if (head.ok && isImageContentType(head.headers.get('content-type'))) return parsed.href;
  } catch (e) {}

  try {
    var result = await fetch(parsed.href, {
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
      headers: Object.assign({}, headers, { Range: 'bytes=0-2047' })
    });
    if (result.body) {
      try { await result.body.cancel(); } catch (e) {}
    }
    if (result.ok && isImageContentType(result.headers.get('content-type'))) return parsed.href;
  } catch (e) {}

  return '';
}

async function fetchSiteIcon(rawUrl) {
  var target;
  try {
    target = new URL(rawUrl);
  } catch (e) {
    throw new Error('链接格式错误');
  }
  await assertPublicUrl(target);

  var baseUrl = target.href;
  var html = '';
  try {
    var response = await fetch(target.href, {
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
      headers: browserHeaders()
    });
    var contentType = response.headers.get('content-type') || '';
    if (response.ok && (!contentType || /text\/html|application\/xhtml\+xml/i.test(contentType))) {
      baseUrl = response.url || target.href;
      html = await readLimitedText(response, 200000);
    }
  } catch (e) {}

  var host = target.hostname.replace(/^www\./i, '');
  var candidates = parseIconLinks(html, baseUrl).slice(0, 3);
  candidates.push(new URL('/favicon.ico', target.origin).href);
  candidates.push(new URL('/favicon.png', target.origin).href);
  candidates.push(new URL('/apple-touch-icon.png', target.origin).href);
  candidates.push('https://favicon.im/' + encodeURIComponent(host));
  candidates.push('https://api.faviconkit.com/' + encodeURIComponent(host) + '/64');

  var unique = [];
  candidates.forEach(function (url) {
    if (url && unique.indexOf(url) === -1) unique.push(url);
  });

  var results = await Promise.all(unique.slice(0, 8).map(function (url) {
    return probeIcon(url, target.origin + '/');
  }));
  var found = results.find(function (url) { return Boolean(url); });
  if (found) return found;

  return new URL('/favicon.ico', target.origin).href;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function passwordMatches(value) {
  return crypto.timingSafeEqual(sha256(value), sha256(adminPassword));
}

function getToken(req) {
  var header = req.headers.authorization || '';
  var match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1] : '';
}

function isAuthed(req) {
  var token = getToken(req);
  var expires = sessions.get(token);
  if (!expires) return false;
  if (expires < Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function normalizeCategoryName(value) {
  var name = String(value || '').trim();
  if (!name || name.length > 12) throw new Error('分类名称需为 1-12 个字符');
  return name;
}

function normalizeIcon(value) {
  var icon = String(value || '').trim();
  if (!icon) return '';
  if (/^https?:\/\//i.test(icon)) {
    if (icon.length > 500) throw new Error('图标地址过长');
    return icon;
  }
  if (icon.length > 8) throw new Error('图标最多 8 个字符');
  return icon;
}

function normalizeBookmark(input, categories) {
  if (!input || typeof input !== 'object') throw new Error('参数错误');
  var title = String(input.title || '').trim();
  var url = String(input.url || '').trim();
  var icon = normalizeIcon(input.icon);
  var category = String(input.category || 'default').trim() || 'default';
  if (!title || title.length > 24) throw new Error('名称需为 1-24 个字符');
  if (!/^(https?:\/\/|mailto:)/i.test(url) || url.length > 500) throw new Error('链接需以 http(s):// 或 mailto: 开头');
  if (!categories.some(function (item) { return item.id === category; })) throw new Error('分类不存在');
  return { title: title, url: url, icon: icon, category: category };
}

function handleApi(req, res, pathname, query) {
  var method = req.method || 'GET';

  if (pathname === '/api/bookmarks' && method === 'GET') {
    sendJSON(res, 200, { ok: true, bookmarks: readBookmarks() });
    return;
  }

  if (pathname === '/api/categories' && method === 'GET') {
    sendJSON(res, 200, { ok: true, categories: readCategories() });
    return;
  }

  if (pathname === '/api/session' && method === 'GET') {
    sendJSON(res, 200, { ok: true, authenticated: isAuthed(req) });
    return;
  }

  if (pathname === '/api/login' && method === 'POST') {
    readBody(req).then(function (body) {
      if (!passwordMatches(body.password || '')) {
        sendJSON(res, 401, { ok: false, error: '密码错误' });
        return;
      }
      var token = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, Date.now() + sessionTtl);
      sendJSON(res, 200, { ok: true, token: token, expiresIn: sessionTtl });
    }).catch(function (e) {
      sendJSON(res, 400, { ok: false, error: e.message });
    });
    return;
  }

  if (pathname === '/api/logout' && method === 'POST') {
    sessions.delete(getToken(req));
    sendJSON(res, 200, { ok: true });
    return;
  }

  if (!isAuthed(req)) {
    sendJSON(res, 401, { ok: false, error: '请先验证身份' });
    return;
  }

  if (pathname === '/api/favicon' && method === 'GET') {
    var params = new URLSearchParams(query || '');
    fetchSiteIcon(params.get('url') || '')
      .then(function (icon) {
        sendJSON(res, 200, { ok: true, icon: icon });
      })
      .catch(function (e) {
        sendJSON(res, 400, { ok: false, error: e.message || '获取站点图标失败' });
      });
    return;
  }

  if (pathname === '/api/categories' && method === 'POST') {
    readBody(req).then(function (body) {
      var name = normalizeCategoryName(body.name);
      var list = readCategories();
      if (list.some(function (item) { return item.name === name; })) {
        throw new Error('分类名称已存在');
      }
      var category = {
        id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        name: name
      };
      list.push(category);
      writeCategories(list);
      sendJSON(res, 200, { ok: true, category: category });
    }).catch(function (e) {
      sendJSON(res, 400, { ok: false, error: e.message });
    });
    return;
  }

  var moveMatch = /^\/api\/categories\/([^/]+)\/move$/.exec(pathname);
  if (moveMatch && method === 'POST') {
    readBody(req).then(function (body) {
      var id = moveMatch[1];
      var direction = body.direction;
      if (direction !== 'up' && direction !== 'down') throw new Error('排序方向错误');
      var list = readCategories();
      var index = list.findIndex(function (item) { return item.id === id; });
      if (index === -1) throw new Error('分类不存在');
      var target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= list.length) return list;
      var current = list[index];
      list[index] = list[target];
      list[target] = current;
      writeCategories(list);
      return list;
    }).then(function (list) {
      sendJSON(res, 200, { ok: true, categories: list });
    }).catch(function (e) {
      sendJSON(res, 400, { ok: false, error: e.message });
    });
    return;
  }

  var categoryMatch = /^\/api\/categories\/([^/]+)$/.exec(pathname);
  if (categoryMatch) {
    var categoryId = categoryMatch[1];
    var categoryList = readCategories();
    var categoryIndex = categoryList.findIndex(function (item) { return item.id === categoryId; });
    if (categoryIndex === -1) {
      sendJSON(res, 404, { ok: false, error: '分类不存在' });
      return;
    }

    if (method === 'PUT') {
      readBody(req).then(function (body) {
        var name = normalizeCategoryName(body.name);
        var current = readCategories();
        var currentIndex = current.findIndex(function (item) { return item.id === categoryId; });
        if (currentIndex === -1) throw new Error('分类不存在');
        if (current.some(function (item) { return item.name === name && item.id !== categoryId; })) {
          throw new Error('分类名称已存在');
        }
        current[currentIndex].name = name;
        writeCategories(current);
        sendJSON(res, 200, { ok: true, category: current[currentIndex] });
      }).catch(function (e) {
        sendJSON(res, 400, { ok: false, error: e.message });
      });
      return;
    }

    if (method === 'DELETE') {
      if (categoryId === 'default') {
        sendJSON(res, 400, { ok: false, error: '默认分类不能删除' });
        return;
      }
      categoryList.splice(categoryIndex, 1);
      writeCategories(categoryList);
      var moved = readBookmarks().map(function (item) {
        return item.category === categoryId ? Object.assign({}, item, { category: 'default' }) : item;
      });
      writeBookmarks(moved);
      sendJSON(res, 200, { ok: true });
      return;
    }
  }

  if (pathname === '/api/bookmarks' && method === 'POST') {
    readBody(req).then(function (body) {
      var item = normalizeBookmark(body, readCategories());
      item.id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
      var list = readBookmarks();
      list.push(item);
      writeBookmarks(list);
      sendJSON(res, 200, { ok: true, bookmark: item });
    }).catch(function (e) {
      sendJSON(res, 400, { ok: false, error: e.message });
    });
    return;
  }

  var bookmarkMoveMatch = /^\/api\/bookmarks\/([^/]+)\/move$/.exec(pathname);
  if (bookmarkMoveMatch && method === 'POST') {
    readBody(req).then(function (body) {
      var id = bookmarkMoveMatch[1];
      var direction = body.direction;
      if (direction !== 'up' && direction !== 'down') throw new Error('排序方向错误');
      var list = readBookmarks();
      var index = list.findIndex(function (item) { return item.id === id; });
      if (index === -1) throw new Error('书签不存在');
      var category = list[index].category || 'default';
      var sameGroup = [];
      list.forEach(function (item, itemIndex) {
        if ((item.category || 'default') === category) sameGroup.push(itemIndex);
      });
      var position = sameGroup.indexOf(index);
      var targetPosition = direction === 'up' ? position - 1 : position + 1;
      if (targetPosition < 0 || targetPosition >= sameGroup.length) return list;
      var targetIndex = sameGroup[targetPosition];
      var current = list[index];
      list[index] = list[targetIndex];
      list[targetIndex] = current;
      writeBookmarks(list);
      return list;
    }).then(function (list) {
      sendJSON(res, 200, { ok: true, bookmarks: list });
    }).catch(function (e) {
      sendJSON(res, 400, { ok: false, error: e.message });
    });
    return;
  }

  var editMatch = /^\/api\/bookmarks\/([^/]+)$/.exec(pathname);
  if (editMatch) {
    var id = editMatch[1];
    var list = readBookmarks();
    var index = list.findIndex(function (item) { return item.id === id; });
    if (index === -1) {
      sendJSON(res, 404, { ok: false, error: '书签不存在' });
      return;
    }

    if (method === 'PUT') {
      readBody(req).then(function (body) {
        var item = normalizeBookmark(body, readCategories());
        list[index] = Object.assign({}, item, { id: id });
        writeBookmarks(list);
        sendJSON(res, 200, { ok: true, bookmark: list[index] });
      }).catch(function (e) {
        sendJSON(res, 400, { ok: false, error: e.message });
      });
      return;
    }

    if (method === 'DELETE') {
      list.splice(index, 1);
      writeBookmarks(list);
      sendJSON(res, 200, { ok: true });
      return;
    }
  }

  sendJSON(res, 404, { ok: false, error: '接口不存在' });
}

http.createServer(function (req, res) {
  var rawUrl = req.url || '/';
  var queryIndex = rawUrl.indexOf('?');
  var urlPath = decodeURIComponent(queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex));
  var query = queryIndex === -1 ? '' : rawUrl.slice(queryIndex + 1);

  if (urlPath.indexOf('/api/') === 0) {
    handleApi(req, res, urlPath, query);
    return;
  }

  if (urlPath.indexOf('/data/') === 0 || urlPath.indexOf('/.') === 1) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  var filePath = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
  var relative = path.relative(root, filePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, function (err, data) {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
    });
    res.end(data);
  });
}).listen(port, '127.0.0.1', function () {
  console.log('Server running at http://127.0.0.1:' + port);
});
