const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = __dirname;
const port = Number(process.env.PORT) || 8080;
const dataDir = path.join(root, 'data');
const bookmarksFile = path.join(dataDir, 'bookmarks.json');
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
    return Array.isArray(data) ? data : [];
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

function normalizeBookmark(input) {
  if (!input || typeof input !== 'object') throw new Error('参数错误');
  var title = String(input.title || '').trim();
  var url = String(input.url || '').trim();
  var icon = String(input.icon || '').trim();
  if (!title || title.length > 24) throw new Error('名称需为 1-24 个字符');
  if (!/^(https?:\/\/|mailto:)/i.test(url) || url.length > 500) throw new Error('链接需以 http(s):// 或 mailto: 开头');
  if (icon.length > 8) throw new Error('图标最多 8 个字符');
  return { title: title, url: url, icon: icon };
}

function handleApi(req, res, pathname) {
  var method = req.method || 'GET';

  if (pathname === '/api/bookmarks' && method === 'GET') {
    sendJSON(res, 200, { ok: true, bookmarks: readBookmarks() });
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

  if (pathname === '/api/bookmarks' && method === 'POST') {
    readBody(req).then(function (body) {
      var item = normalizeBookmark(body);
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
        var item = normalizeBookmark(body);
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
  var urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath.indexOf('/api/') === 0) {
    handleApi(req, res, urlPath);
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
