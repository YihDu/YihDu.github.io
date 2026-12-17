(function () {
  var article = document.querySelector('[data-article-page]');
  var body = document.querySelector('[data-article-body]');
  if (!article || !body) return;

  /* 1. Build Connectionism-style nested left TOC with collapsible subsections + active dot marker */
  var headings = Array.from(body.querySelectorAll('h2, h3')).filter(function (h) {
    return !h.closest('.footnotes');
  });
  var tocDesktop = document.querySelector('[data-toc-desktop]');
  var tocDesktopList = document.querySelector('[data-toc-desktop-list]');
  var tocMarker = document.querySelector('[data-toc-marker]');
  var tocMobile = document.querySelector('[data-toc-mobile]');
  var tocMobileList = document.querySelector('[data-toc-mobile-list]');
  var usedIds = new Set(Array.from(document.querySelectorAll('[id]')).map(function (el) { return el.id; }));

  function slugify(text) {
    var base = text.toLowerCase().trim()
      .replace(/[^\w\u4e00-\u9fff\s-]/g, '')
      .replace(/\s+/g, '-') || 'section';
    var id = base;
    var i = 2;
    while (usedIds.has(id)) {
      id = base + '-' + i;
      i += 1;
    }
    usedIds.add(id);
    return id;
  }

  var tocEntryMap = new Map();
  if (headings.length >= 2) {
    var currentGroup = null;
    var groupIdx = 0;

    headings.forEach(function (heading) {
      if (!heading.id) heading.id = slugify(heading.textContent);
      var titleText = heading.textContent.trim();
      var isH3 = heading.tagName === 'H3';

      /* Connectionism trailing # heading anchor */
      if (!heading.querySelector('.heading-anchor')) {
        var anchor = document.createElement('a');
        anchor.className = 'heading-anchor';
        anchor.href = '#' + heading.id;
        anchor.setAttribute('aria-label', 'Link to ' + titleText);
        anchor.title = 'Link to this section';
        anchor.textContent = '#';
        heading.appendChild(anchor);
      }

      /* Mobile flat list */
      if (tocMobileList) {
        var mLi = document.createElement('li');
        mLi.className = isH3 ? 'toc-depth-3' : 'toc-depth-2';
        var mA = document.createElement('a');
        mA.href = '#' + heading.id;
        mA.textContent = titleText;
        mLi.appendChild(mA);
        tocMobileList.appendChild(mLi);
      }

      /* Desktop collapsible hierarchy */
      if (tocDesktopList) {
        var link = document.createElement('a');
        link.href = '#' + heading.id;
        link.textContent = titleText;

        if (!isH3 || !currentGroup) {
          var li = document.createElement('li');
          li.className = 'toc-item';
          li.appendChild(link);
          tocDesktopList.appendChild(li);
          currentGroup = { li: li, sublist: null, expander: null, id: heading.id };
          tocEntryMap.set(heading.id, { link: link, group: currentGroup, isChild: false });
        } else {
          if (!currentGroup.sublist) {
            groupIdx += 1;
            var subId = 'toc-children-' + groupIdx;
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'toc-expander';
            btn.setAttribute('aria-expanded', 'false');
            btn.setAttribute('aria-controls', subId);
            btn.setAttribute('aria-label', 'Toggle subsections');
            btn.innerHTML = '<span class="toc-expander-icon" aria-hidden="true">›</span>';

            var sub = document.createElement('ul');
            sub.className = 'toc-list toc-level-2';
            sub.id = subId;
            sub.hidden = true;

            btn.addEventListener('click', function () {
              var open = btn.getAttribute('aria-expanded') === 'true';
              btn.setAttribute('aria-expanded', String(!open));
              sub.hidden = open;
              updateMarker();
            });

            currentGroup.li.classList.add('has-children');
            currentGroup.li.insertBefore(btn, currentGroup.li.firstChild);
            currentGroup.li.appendChild(sub);
            currentGroup.sublist = sub;
            currentGroup.expander = btn;
          }
          var childLi = document.createElement('li');
          childLi.className = 'toc-item';
          childLi.appendChild(link);
          currentGroup.sublist.appendChild(childLi);
          tocEntryMap.set(heading.id, { link: link, group: currentGroup, isChild: true });
        }
      }
    });

    if (tocDesktop) tocDesktop.hidden = false;
    if (tocMobile) tocMobile.hidden = false;

    var activeId = headings[0].id;

    function updateMarker() {
      if (!tocDesktop || !tocMarker) return;
      var entry = tocEntryMap.get(activeId);
      if (!entry) return;
      var targetEl = entry.link;
      if (entry.isChild && entry.group.sublist && entry.group.sublist.hidden) {
        targetEl = entry.group.li.querySelector(':scope > a') || entry.link;
      }
      var tocRect = tocDesktop.getBoundingClientRect();
      var linkRect = targetEl.getBoundingClientRect();
      if (!linkRect.height) return;
      var y = (linkRect.top - tocRect.top) + tocDesktop.scrollTop + (linkRect.height / 2) - 2.5;
      tocMarker.style.setProperty('--toc-active-marker-y', y.toFixed(1) + 'px');
      tocDesktop.classList.add('has-active-marker');
    }

    function setActive(id) {
      activeId = id;
      tocEntryMap.forEach(function (entry, key) {
        var on = key === id;
        entry.link.classList.toggle('is-active', on);
        if (on) {
          entry.link.setAttribute('aria-current', 'location');
          if (entry.isChild && entry.group.expander && entry.group.sublist) {
            entry.group.expander.setAttribute('aria-expanded', 'true');
            entry.group.sublist.hidden = false;
          }
        } else {
          entry.link.removeAttribute('aria-current');
        }
      });
      updateMarker();
    }

    if ('IntersectionObserver' in window) {
      setActive(activeId);
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) setActive(entry.target.id);
        });
      }, { rootMargin: '-10% 0px -75% 0px', threshold: 0 });
      headings.forEach(function (h) { observer.observe(h); });
      window.addEventListener('resize', updateMarker, { passive: true });
    }
  }

  /* 2. Wrap wide tables for clean horizontal scrolling */
  Array.from(body.querySelectorAll('table')).forEach(function (table) {
    if (table.parentElement && table.parentElement.classList.contains('table-wrap')) return;
    var wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  /* 3. Connectionism-style Code Block Copy Button & Lowercase Language Tag */
  var copyIcon = '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"></path><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"></path></svg>';
  var checkIcon = '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"></path></svg>';

  Array.from(body.querySelectorAll('pre')).forEach(function (pre) {
    var wrapper = pre.closest('.code-block-wrapper');
    if (!wrapper) {
      var host = pre.closest('div.highlighter-rouge') || pre;
      if (host.className) {
        var match = host.className.match(/language-([a-z0-9_+-]+)/i);
        if (match && match[1] !== 'plaintext') pre.setAttribute('data-lang', match[1]);
      }
      wrapper = document.createElement('div');
      wrapper.className = 'code-block-wrapper';
      host.parentNode.insertBefore(wrapper, host);
      wrapper.appendChild(host);
    }
    if (wrapper.querySelector('.copy-button')) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-button';
    btn.setAttribute('aria-label', 'Copy code to clipboard');
    btn.title = 'Copy code';
    btn.innerHTML = copyIcon;
    btn.addEventListener('click', function () {
      if (!navigator.clipboard || !navigator.clipboard.writeText) return;
      navigator.clipboard.writeText(pre.textContent.trim()).then(function () {
        btn.innerHTML = checkIcon;
        btn.classList.add('is-copied');
        setTimeout(function () {
          btn.innerHTML = copyIcon;
          btn.classList.remove('is-copied');
        }, 1600);
      }).catch(function () {});
    });
    wrapper.appendChild(btn);
  });

  /* 4. Footnotes: clicking [1] toggles a quiet inline note right below the paragraph */
  Array.from(body.querySelectorAll('sup[id^="fnref"] a.footnote')).forEach(function (ref) {
    ref.addEventListener('click', function (event) {
      var targetId = (ref.getAttribute('href') || '').replace(/^#/, '');
      var fnItem = targetId ? document.getElementById(targetId) : null;
      var hostBlock = ref.closest('p, li, blockquote, dd');
      if (!fnItem || !hostBlock) return;

      event.preventDefault();
      var next = hostBlock.nextElementSibling;
      if (next && next.classList.contains('footnote-inline-card') && next.dataset.fnId === targetId) {
        next.remove();
        return;
      }

      var clone = fnItem.cloneNode(true);
      Array.from(clone.querySelectorAll('.reversefootnote')).forEach(function (el) { el.remove(); });
      var card = document.createElement('aside');
      card.className = 'footnote-inline-card';
      card.dataset.fnId = targetId;
      card.innerHTML = '<span class="footnote-inline-num">[' + ref.textContent.trim() + ']</span>' + clone.innerHTML;
      hostBlock.insertAdjacentElement('afterend', card);
      if (typeof window.renderMathInElement === 'function') {
        window.renderMathInElement(card, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '\\[', right: '\\]', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false }
          ],
          throwOnError: false
        });
      }
    });
  });

  /* 5. KaTeX auto-render */
  function renderMath() {
    if (typeof window.renderMathInElement !== 'function') return false;
    window.renderMathInElement(body, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '\\[', right: '\\]', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false }
      ],
      throwOnError: false
    });
    return true;
  }

  if (!renderMath()) {
    window.addEventListener('load', renderMath);
  }
}());
