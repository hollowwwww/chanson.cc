(function () {
  'use strict';

  var TOKEN_KEY = 'chanson-bookmark-token';
  var token = '';
  var bookmarks = [];
  var authenticated = false;
  var editingId = null;

  var nav = document.getElementById('nav');
  var panel = document.getElementById('admin-panel');
  var toggle = document.getElementById('admin-toggle');
  var status = document.getElementById('admin-status');
  var loginForm = document.getElementById('login-form');
  var loginPassword = document.getElementById('login-password');
  var bookmarkForm = document.getElementById('bookmark-form');
  var titleInput = document.getElementById('bookmark-title');
  var urlInput = document.getElementById('bookmark-url');
  var iconInput = document.getElementById('bookmark-icon');
  var submitBtn = document.getElementById('bookmark-submit');
  var cancelBtn = document.getElementById('bookmark-cancel');
  var list = document.getElementById('bookmark-list');
  var logoutBtn = document.getElementById('logout-btn');

  if (!nav || !panel || !toggle || !status || !loginForm || !bookmarkForm || !list) return;

  function api(path, options) {
    options = options || {};
    var headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (options.body) headers['Content-Type'] = 'application/json';

    return fetch(path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () {
        throw new Error('服务返回格式错误');
      }).then(function (data) {
        if (!res.ok || data.ok === false) throw new Error(data.error || '请求失败');
        return data;
      });
    });
  }

  function setStatus(message) {
    status.textContent = message || '';
  }

  function renderNav() {
    nav.textContent = '';
    bookmarks.forEach(function (item) {
      var link = document.createElement('a');
      link.className = 'nav-btn';
      link.href = item.url;
      if (/^https?:\/\//i.test(item.url)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      link.textContent = (item.icon ? item.icon + ' ' : '') + item.title;
      nav.appendChild(link);
    });
  }

  function makeActionButton(text, action, id) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'bm-action';
    button.textContent = text;
    button.dataset.action = action;
    button.dataset.id = id;
    return button;
  }

  function renderList() {
    list.textContent = '';
    bookmarks.forEach(function (item) {
      var li = document.createElement('li');

      var label = document.createElement('span');
      label.className = 'bm-label';
      label.textContent = (item.icon ? item.icon + ' ' : '') + item.title;
      label.title = item.url;

      var actions = document.createElement('span');
      actions.className = 'bm-actions';
      actions.appendChild(makeActionButton('编辑', 'edit', item.id));
      actions.appendChild(makeActionButton('删除', 'delete', item.id));

      li.appendChild(label);
      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function resetForm() {
    editingId = null;
    bookmarkForm.reset();
    submitBtn.textContent = '添加';
    cancelBtn.hidden = true;
  }

  function setAuthenticated(value) {
    authenticated = value;
    loginForm.hidden = value;
    bookmarkForm.hidden = !value;
    list.hidden = !value;
    logoutBtn.hidden = !value;
    toggle.textContent = value ? '关闭管理' : '管理书签';
    if (!value) resetForm();
    else renderList();
  }

  function loadBookmarks() {
    return api('/api/bookmarks').then(function (data) {
      bookmarks = data.bookmarks || [];
      renderNav();
      if (authenticated) renderList();
    }).catch(function (e) {
      setStatus('书签服务暂不可用：' + e.message);
    });
  }

  function checkSession() {
    if (!token) {
      setAuthenticated(false);
      loadBookmarks();
      return;
    }
    api('/api/session').then(function (data) {
      if (!data.authenticated) throw new Error('登录已过期');
      setAuthenticated(true);
      setStatus('已验证，可以添加或编辑书签');
      loadBookmarks();
    }).catch(function () {
      token = '';
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
      setAuthenticated(false);
      loadBookmarks();
    });
  }

  try {
    token = sessionStorage.getItem(TOKEN_KEY) || '';
  } catch (e) {
    token = '';
  }

  toggle.addEventListener('click', function () {
    var willOpen = panel.hidden;
    panel.hidden = !willOpen;
    toggle.setAttribute('aria-expanded', String(willOpen));
    if (willOpen && !authenticated) loginPassword.focus();
  });

  loginForm.addEventListener('submit', function (e) {
    e.preventDefault();
    setStatus('验证中...');
    api('/api/login', { method: 'POST', body: { password: loginPassword.value } })
      .then(function (data) {
        token = data.token;
        try { sessionStorage.setItem(TOKEN_KEY, token); } catch (err) {}
        loginPassword.value = '';
        setAuthenticated(true);
        setStatus('验证成功，可以添加或编辑书签');
        loadBookmarks();
      })
      .catch(function (err) {
        setStatus(err.message);
      });
  });

  logoutBtn.addEventListener('click', function () {
    api('/api/logout', { method: 'POST' }).catch(function () {});
    token = '';
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
    setAuthenticated(false);
    setStatus('已退出管理');
  });

  bookmarkForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!authenticated) return;

    var body = {
      title: titleInput.value.trim(),
      url: urlInput.value.trim(),
      icon: iconInput.value.trim()
    };
    var isEdit = Boolean(editingId);
    var path = isEdit ? '/api/bookmarks/' + encodeURIComponent(editingId) : '/api/bookmarks';
    var method = isEdit ? 'PUT' : 'POST';

    submitBtn.disabled = true;
    setStatus(isEdit ? '保存中...' : '添加中...');

    api(path, { method: method, body: body })
      .then(function () {
        resetForm();
        setStatus(isEdit ? '书签已保存' : '书签已添加');
        return loadBookmarks();
      })
      .catch(function (err) {
        setStatus(err.message);
      })
      .finally(function () {
        submitBtn.disabled = false;
      });
  });

  cancelBtn.addEventListener('click', resetForm);

  list.addEventListener('click', function (e) {
    var button = e.target.closest('button[data-action]');
    if (!button || !authenticated) return;

    var id = button.dataset.id;
    var item = bookmarks.find(function (b) { return b.id === id; });
    if (!item) return;

    if (button.dataset.action === 'edit') {
      editingId = id;
      titleInput.value = item.title;
      urlInput.value = item.url;
      iconInput.value = item.icon || '';
      submitBtn.textContent = '保存';
      cancelBtn.hidden = false;
      titleInput.focus();
      return;
    }

    if (button.dataset.action === 'delete') {
      if (!window.confirm('确定删除书签「' + item.title + '」吗？')) return;
      setStatus('删除中...');
      api('/api/bookmarks/' + encodeURIComponent(id), { method: 'DELETE' })
        .then(function () {
          if (editingId === id) resetForm();
          setStatus('书签已删除');
          return loadBookmarks();
        })
        .catch(function (err) {
          setStatus(err.message);
        });
    }
  });

  checkSession();
})();
