var BING_HOST = 'https://www.bing.com';
var FALLBACK_BG = 'assets/img/bing-default.jpg';

function getBingImages(imgUrls) {
  var indexName = 'bing-image-index';
  var index = readIndex(indexName);
  var $panel = document.getElementById('background');
  if (!$panel) return;

  if (isNaN(index) || index < 0 || index >= imgUrls.length - 1) index = 0;
  else index++;

  var url = BING_HOST + imgUrls[index];
  var settled = false;
  var probe = new Image();

  function useLocal() {
    if (settled) return;
    settled = true;
    $panel.style.background = '#0b1120 url("' + FALLBACK_BG + '") center center / cover no-repeat';
  }

  probe.onload = function () {
    if (settled) return;
    settled = true;
    $panel.style.background = '#0b1120 url("' + url + '") center center / cover no-repeat';
  };
  probe.onerror = useLocal;
  setTimeout(useLocal, 6000);
  probe.src = url;

  writeIndex(indexName, index);
}

function readIndex(name) {
  try {
    return parseInt(sessionStorage.getItem(name), 10);
  } catch (e) {
    return NaN;
  }
}

function writeIndex(name, value) {
  try {
    sessionStorage.setItem(name, value);
  } catch (e) {}
}

function getHitokoto() {
  var el = document.getElementById('description');
  if (!el) return;

  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = setTimeout(function () {
    if (controller) controller.abort();
  }, 5000);

  fetch('https://v1.hitokoto.cn', controller ? { signal: controller.signal } : undefined)
    .then(function (res) {
      if (!res.ok) throw new Error('network error');
      return res.json();
    })
    .then(function (res) {
      el.innerHTML = res.hitokoto + '<br/><strong>-「' + res.from + '」</strong>';
    })
    .catch(function () {})
    .finally(function () {
      clearTimeout(timer);
    });
}

window.addEventListener('load', function () {
  document.querySelectorAll('.iUp').forEach(function (el) {
    el.classList.add('up');
  });
  var footerYear = document.getElementById('footer-year');
  if (footerYear) footerYear.textContent = new Date().getFullYear();
  getHitokoto();
  initLiquidGlass();
});

function initLiquidGlass() {
  var glass = document.querySelector('.glass-card');
  var bg = document.getElementById('background');
  if (!glass) return;

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!finePointer || reduce) return;

  var state = { x: 0, y: 0, tx: 0, ty: 0 };

  window.addEventListener(
    'pointermove',
    function (e) {
      state.tx = (e.clientX / window.innerWidth) * 2 - 1;
      state.ty = (e.clientY / window.innerHeight) * 2 - 1;
    },
    { passive: true }
  );

  function tick() {
    state.x += (state.tx - state.x) * 0.08;
    state.y += (state.ty - state.y) * 0.08;

    glass.style.transform =
      'rotateX(' + (-state.y * 6).toFixed(2) + 'deg) rotateY(' + (state.x * 6).toFixed(2) + 'deg)';
    glass.style.setProperty('--dx', (state.x * 14).toFixed(1) + 'px');
    glass.style.setProperty('--dy', (state.y * 14).toFixed(1) + 'px');

    if (bg) {
      bg.style.backgroundPosition =
        (50 + state.x * 2.5).toFixed(2) + '% ' + (50 + state.y * 2.5).toFixed(2) + '%';
    }

    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
}
