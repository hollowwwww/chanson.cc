(function () {
  'use strict';

  var TOKEN_KEY = 'chanson-bookmark-token';
  var token = '';
  var bookmarks = [];
  var categories = [];
  var authenticated = false;
  var editingId = null;
  var editingCategoryId = null;
  var activeCategory = 'all';
  var faviconTimer = null;
  var faviconSeq = 0;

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
  var iconPreview = document.getElementById('icon-preview');
  var iconPreviewImg = document.getElementById('icon-preview-img');
  var categorySelect = document.getElementById('bookmark-category');
  var submitBtn = document.getElementById('bookmark-submit');
  var cancelBtn = document.getElementById('bookmark-cancel');
  var categoryForm = document.getElementById('category-form');
  var categoryInput = document.getElementById('category-name');
  var categorySubmit = document.getElementById('category-submit');
  var categoryCancel = document.getElementById('category-cancel');
  var categoryList = document.getElementById('category-list');
  var list = document.getElementById('bookmark-list');
  var logoutBtn = document.getElementById('logout-btn');
  var bookmarkAdd = document.getElementById('bookmark-add');
  var bookmarkModal = document.getElementById('bookmark-modal');
  var bookmarkModalTitle = document.getElementById('bookmark-modal-title');
  var bookmarkModalClose = document.getElementById('bookmark-modal-close');

  if (!nav || !panel || !toggle || !status || !loginForm || !bookmarkForm || !categoryForm || !list || !categoryList || !iconInput || !iconPreview || !iconPreviewImg || !categorySelect || !bookmarkAdd || !bookmarkModal || !bookmarkModalTitle || !bookmarkModalClose) return;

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

  function categoryName(id) {
    var item = categories.find(function (category) { return category.id === id; });
    return item ? item.name : '未分类';
  }

  function countOf(id) {
    return bookmarks.filter(function (item) { return item.category === id; }).length;
  }

  function renderCategoryOptions(selectedId) {
    categorySelect.textContent = '';
    categories.forEach(function (item) {
      var option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.name;
      categorySelect.appendChild(option);
    });
    var target = selectedId && categories.some(function (item) { return item.id === selectedId; })
      ? selectedId
      : categories[0] ? categories[0].id : '';
    if (target) categorySelect.value = target;
  }

  function isIconUrl(icon) {
    return /^https?:\/\//i.test(icon || '');
  }

  function appendIcon(container, icon) {
    if (!icon) return;
    var node;
    if (isIconUrl(icon)) {
      node = document.createElement('img');
      node.className = 'bm-icon';
      node.src = icon;
      node.alt = '';
      node.loading = 'lazy';
      node.referrerPolicy = 'no-referrer';
      node.onerror = function () { node.remove(); };
    } else {
      node = document.createElement('span');
      node.className = 'bm-icon-text';
      node.textContent = icon;
    }
    container.appendChild(node);
  }

  function appendLabel(container, item) {
    appendIcon(container, item.icon);
    var text = document.createElement('span');
    text.className = 'label-text';
    text.textContent = item.title;
    container.appendChild(text);
  }

  function makeLink(item) {
    var link = document.createElement('a');
    link.className = 'nav-btn';
    link.href = item.url;
    if (/^https?:\/\//i.test(item.url)) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    appendLabel(link, item);
    link.title = item.url;
    return link;
  }

  function renderNav() {
    nav.textContent = '';

    var tabs = document.createElement('div');
    tabs.className = 'category-tabs';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', '分类筛选');

    function addTab(id, label, count) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'category-tab' + (activeCategory === id ? ' is-active' : '');
      button.dataset.category = id;
      button.setAttribute('aria-pressed', String(activeCategory === id));
      button.textContent = label + ' · ' + count;
      tabs.appendChild(button);
    }

    addTab('all', '全部', bookmarks.length);
    categories.forEach(function (item) {
      addTab(item.id, item.name, countOf(item.id));
    });

    var groups = document.createElement('div');
    groups.className = 'nav-groups';

    function addGroup(id, name, items) {
      var section = document.createElement('section');
      section.className = 'nav-group';

      var heading = document.createElement('h2');
      heading.className = 'nav-group-title';
      heading.textContent = name;

      var links = document.createElement('div');
      links.className = 'nav-group-links';
      if (items.length) {
        items.forEach(function (item) { links.appendChild(makeLink(item)); });
      } else {
        var empty = document.createElement('span');
        empty.className = 'nav-empty';
        empty.textContent = '暂无书签';
        links.appendChild(empty);
      }

      section.appendChild(heading);
      section.appendChild(links);
      groups.appendChild(section);
    }

    var visibleCategories = categories.filter(function (item) {
      return activeCategory === 'all' || item.id === activeCategory;
    });
    visibleCategories.forEach(function (item) {
      addGroup(item.id, item.name, bookmarks.filter(function (bookmark) {
        return bookmark.category === item.id;
      }));
    });

    var unknown = bookmarks.filter(function (item) {
      return !categories.some(function (category) { return category.id === item.category; });
    });
    if (unknown.length && activeCategory === 'all') {
      addGroup('unknown', '未分类', unknown);
    }

    if (!groups.children.length) {
      var emptyNav = document.createElement('p');
      emptyNav.className = 'nav-empty';
      emptyNav.textContent = '暂无分类，登录后可以添加';
      groups.appendChild(emptyNav);
    }

    nav.appendChild(tabs);
    nav.appendChild(groups);
  }

  function makeActionButton(text, action, id, attribute) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'bm-action';
    button.textContent = text;
    button.setAttribute(attribute || 'data-action', action);
    button.setAttribute('data-id', id);
    return button;
  }

  function renderCategoryList() {
    categoryList.textContent = '';
    categories.forEach(function (item, index) {
      var li = document.createElement('li');

      var label = document.createElement('span');
      label.className = 'bm-label';
      label.textContent = item.name + ' · ' + countOf(item.id) + ' 个';
      label.title = item.name;

      var actions = document.createElement('span');
      actions.className = 'bm-actions';
      var moveUp = makeActionButton('↑', 'move-up', item.id, 'data-category-action');
      var moveDown = makeActionButton('↓', 'move-down', item.id, 'data-category-action');
      moveUp.disabled = index === 0;
      moveDown.disabled = index === categories.length - 1;
      moveUp.title = '上移';
      moveDown.title = '下移';
      actions.appendChild(moveUp);
      actions.appendChild(moveDown);
      actions.appendChild(makeActionButton('重命名', 'edit', item.id, 'data-category-action'));
      if (item.id !== 'default') {
        actions.appendChild(makeActionButton('删除', 'delete', item.id, 'data-category-action'));
      }

      li.appendChild(label);
      li.appendChild(actions);
      categoryList.appendChild(li);
    });
  }

  function renderList() {
    list.textContent = '';

    function addGroup(name, items) {
      var heading = document.createElement('li');
      heading.className = 'bm-group-header';
      heading.textContent = name + ' · ' + items.length;
      list.appendChild(heading);

      items.forEach(function (item, index) {
        var li = document.createElement('li');

        var label = document.createElement('span');
        label.className = 'bm-label';
        appendLabel(label, item);
        label.title = item.url;

        var actions = document.createElement('span');
        actions.className = 'bm-actions';
        var moveUp = makeActionButton('↑', 'move-up', item.id);
        var moveDown = makeActionButton('↓', 'move-down', item.id);
        moveUp.disabled = index === 0;
        moveDown.disabled = index === items.length - 1;
        moveUp.title = '上移';
        moveDown.title = '下移';
        actions.appendChild(moveUp);
        actions.appendChild(moveDown);
        actions.appendChild(makeActionButton('编辑', 'edit', item.id));
        actions.appendChild(makeActionButton('删除', 'delete', item.id));

        li.appendChild(label);
        li.appendChild(actions);
        list.appendChild(li);
      });
    }

    categories.forEach(function (item) {
      addGroup(item.name, bookmarks.filter(function (bookmark) {
        return bookmark.category === item.id;
      }));
    });

    var unknown = bookmarks.filter(function (item) {
      return !categories.some(function (category) { return category.id === item.category; });
    });
    if (unknown.length) addGroup('未分类', unknown);

    if (!bookmarks.length) {
      var empty = document.createElement('li');
      empty.className = 'bm-empty';
      empty.textContent = '暂无书签';
      list.appendChild(empty);
    }
  }

  function showIconPreview(icon) {
    iconInput.value = icon || '';
    if (isIconUrl(icon)) {
      iconPreviewImg.onerror = function () {
        iconPreview.hidden = true;
        iconInput.value = '';
      };
      iconPreviewImg.src = icon;
      iconPreview.hidden = false;
    } else {
      iconPreviewImg.removeAttribute('src');
      iconPreview.hidden = true;
    }
  }

  function fetchFavicon(url, quiet) {
    var seq = ++faviconSeq;
    if (!/^https?:\/\//i.test(url)) {
      showIconPreview('');
      return Promise.resolve('');
    }
    if (!quiet) setStatus('正在获取站点图标...');
    return api('/api/favicon?url=' + encodeURIComponent(url)).then(function (data) {
      if (seq !== faviconSeq) return '';
      showIconPreview(data.icon || '');
      if (!quiet) setStatus('已自动获取站点图标');
      return data.icon || '';
    }).catch(function (err) {
      if (seq !== faviconSeq) return '';
      showIconPreview('');
      if (!quiet) setStatus('未能获取站点图标：' + err.message);
      return '';
    });
  }

  function scheduleFaviconFetch() {
    faviconSeq++;
    clearTimeout(faviconTimer);
    var currentUrl = urlInput.value.trim();
    if (!/^https?:\/\//i.test(currentUrl)) {
      showIconPreview('');
      return;
    }
    showIconPreview('');
    faviconTimer = setTimeout(function () {
      fetchFavicon(currentUrl, true);
    }, 500);
  }

  function resetBookmarkForm() {
    editingId = null;
    faviconSeq++;
    clearTimeout(faviconTimer);
    bookmarkForm.reset();
    showIconPreview('');
    renderCategoryOptions();
    submitBtn.textContent = '添加';
    bookmarkModalTitle.textContent = '添加标签';
  }

  function openBookmarkModal(item) {
    if (!authenticated) return;
    resetBookmarkForm();
    if (item) {
      editingId = item.id;
      titleInput.value = item.title;
      urlInput.value = item.url;
      showIconPreview(item.icon || '');
      renderCategoryOptions(item.category);
      submitBtn.textContent = '保存';
      bookmarkModalTitle.textContent = '编辑标签';
    }
    bookmarkModal.hidden = false;
    document.body.classList.add('modal-open');
    titleInput.focus();
  }

  function closeBookmarkModal() {
    bookmarkModal.hidden = true;
    document.body.classList.remove('modal-open');
    resetBookmarkForm();
  }

  function resetCategoryForm() {
    editingCategoryId = null;
    categoryForm.reset();
    categorySubmit.textContent = '添加分类';
    categoryCancel.hidden = true;
  }

  function setAuthenticated(value) {
    authenticated = value;
    loginForm.hidden = value;
    bookmarkAdd.hidden = !value;
    categoryForm.hidden = !value;
    categoryList.hidden = !value;
    list.hidden = !value;
    logoutBtn.hidden = !value;
    toggle.textContent = value ? '关闭管理' : '管理导航';
    if (!value) {
      closeBookmarkModal();
      resetCategoryForm();
    } else {
      renderCategoryOptions();
      renderCategoryList();
      renderList();
    }
  }

  function loadData() {
    return Promise.all([api('/api/categories'), api('/api/bookmarks')]).then(function (results) {
      categories = results[0].categories || [];
      bookmarks = results[1].bookmarks || [];
      if (!categories.some(function (item) { return item.id === activeCategory; }) && activeCategory !== 'all') {
        activeCategory = 'all';
      }
      renderNav();
      renderCategoryOptions(categorySelect.value);
      if (authenticated) {
        renderCategoryList();
        renderList();
      }
    }).catch(function (e) {
      setStatus('书签服务暂不可用：' + e.message);
    });
  }

  function checkSession() {
    if (!token) {
      setAuthenticated(false);
      loadData();
      return;
    }
    api('/api/session').then(function (data) {
      if (!data.authenticated) throw new Error('登录已过期');
      setAuthenticated(true);
      setStatus('已验证，可以管理分类和书签');
      loadData();
    }).catch(function () {
      token = '';
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
      setAuthenticated(false);
      loadData();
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

  urlInput.addEventListener('input', scheduleFaviconFetch);

  bookmarkAdd.addEventListener('click', function () {
    openBookmarkModal();
  });

  bookmarkModalClose.addEventListener('click', closeBookmarkModal);

  bookmarkModal.addEventListener('click', function (e) {
    if (e.target.hasAttribute('data-close-modal')) closeBookmarkModal();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !bookmarkModal.hidden) closeBookmarkModal();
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
        setStatus('验证成功，可以管理分类和书签');
        loadData();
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
      icon: iconInput.value.trim(),
      category: categorySelect.value
    };
    var isEdit = Boolean(editingId);
    var path = isEdit ? '/api/bookmarks/' + encodeURIComponent(editingId) : '/api/bookmarks';
    var method = isEdit ? 'PUT' : 'POST';

    submitBtn.disabled = true;
    setStatus('正在获取站点图标...');

    var prepareIcon = body.icon ? Promise.resolve(body.icon) : fetchFavicon(body.url, true);
    prepareIcon
      .then(function (icon) {
        body.icon = icon;
        setStatus(isEdit ? '保存中...' : '添加中...');
        return api(path, { method: method, body: body });
      })
      .then(function () {
        closeBookmarkModal();
        setStatus(isEdit ? '书签已保存' : '书签已添加');
        return loadData();
      })
      .catch(function (err) {
        setStatus(err.message);
      })
      .finally(function () {
        submitBtn.disabled = false;
      });
  });

  cancelBtn.addEventListener('click', closeBookmarkModal);

  categoryForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!authenticated) return;

    var body = { name: categoryInput.value.trim() };
    var isEdit = Boolean(editingCategoryId);
    var path = isEdit ? '/api/categories/' + encodeURIComponent(editingCategoryId) : '/api/categories';
    var method = isEdit ? 'PUT' : 'POST';

    categorySubmit.disabled = true;
    setStatus(isEdit ? '保存中...' : '添加中...');

    api(path, { method: method, body: body })
      .then(function () {
        resetCategoryForm();
        setStatus(isEdit ? '分类已保存' : '分类已添加');
        return loadData();
      })
      .catch(function (err) {
        setStatus(err.message);
      })
      .finally(function () {
        categorySubmit.disabled = false;
      });
  });

  categoryCancel.addEventListener('click', resetCategoryForm);

  nav.addEventListener('click', function (e) {
    var button = e.target.closest('button[data-category]');
    if (!button) return;
    activeCategory = button.dataset.category;
    renderNav();
  });

  list.addEventListener('click', function (e) {
    var button = e.target.closest('button[data-action]');
    if (!button || !authenticated) return;

    var id = button.dataset.id;
    var item = bookmarks.find(function (bookmark) { return bookmark.id === id; });
    if (!item) return;

    if (button.dataset.action === 'move-up' || button.dataset.action === 'move-down') {
      var direction = button.dataset.action === 'move-up' ? 'up' : 'down';
      setStatus('排序中...');
      api('/api/bookmarks/' + encodeURIComponent(id) + '/move', { method: 'POST', body: { direction: direction } })
        .then(function () {
          setStatus('标签顺序已更新');
          return loadData();
        })
        .catch(function (err) {
          setStatus(err.message);
        });
      return;
    }

    if (button.dataset.action === 'edit') {
      openBookmarkModal(item);
      return;
    }

    if (button.dataset.action === 'delete') {
      if (!window.confirm('确定删除书签「' + item.title + '」吗？')) return;
      setStatus('删除中...');
      api('/api/bookmarks/' + encodeURIComponent(id), { method: 'DELETE' })
        .then(function () {
          if (editingId === id) closeBookmarkModal();
          setStatus('书签已删除');
          return loadData();
        })
        .catch(function (err) {
          setStatus(err.message);
        });
    }
  });

  categoryList.addEventListener('click', function (e) {
    var button = e.target.closest('button[data-category-action]');
    if (!button || !authenticated) return;

    var id = button.dataset.id;
    var item = categories.find(function (category) { return category.id === id; });
    if (!item) return;

    if (button.dataset.categoryAction === 'move-up' || button.dataset.categoryAction === 'move-down') {
      var direction = button.dataset.categoryAction === 'move-up' ? 'up' : 'down';
      setStatus('排序中...');
      api('/api/categories/' + encodeURIComponent(id) + '/move', { method: 'POST', body: { direction: direction } })
        .then(function () {
          setStatus('分类顺序已更新');
          return loadData();
        })
        .catch(function (err) {
          setStatus(err.message);
        });
      return;
    }

    if (button.dataset.categoryAction === 'edit') {
      editingCategoryId = id;
      categoryInput.value = item.name;
      categorySubmit.textContent = '保存分类';
      categoryCancel.hidden = false;
      categoryInput.focus();
      return;
    }

    if (button.dataset.categoryAction === 'delete') {
      var message = '确定删除分类「' + item.name + '」吗？该分类下的书签会移到「' + categoryName('default') + '」。';
      if (!window.confirm(message)) return;
      setStatus('删除中...');
      api('/api/categories/' + encodeURIComponent(id), { method: 'DELETE' })
        .then(function () {
          if (editingCategoryId === id) resetCategoryForm();
          setStatus('分类已删除');
          return loadData();
        })
        .catch(function (err) {
          setStatus(err.message);
        });
    }
  });

  checkSession();
})();
