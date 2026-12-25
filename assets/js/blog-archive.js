(function () {
  var home = document.querySelector('.blog-home');
  if (!home) return;

  var entries = Array.from(document.querySelectorAll('[data-blog-entry]'));
  if (!entries.length) return;

  var tagButtons = Array.from(document.querySelectorAll('[data-tag-filter]'));
  var yearSelect = document.querySelector('[data-year-select]');
  var empty = document.querySelector('.blog-filter-empty');
  var emptyReset = document.querySelector('[data-empty-reset]');
  var status = document.querySelector('[data-filter-status]');
  var countEl = document.querySelector('[data-archive-count]');

  var query = new URLSearchParams(location.search);
  var activeTag = (query.get('tag') || 'All').toLowerCase();
  if (activeTag === 'all') activeTag = 'All';
  var activeYear = query.get('year') || 'All';

  var knownTags = new Set(tagButtons.map(function (btn) { return btn.dataset.tagFilter; }));
  if (activeTag !== 'All' && !knownTags.has(activeTag)) activeTag = 'All';

  function formatCount(n) {
    return n + (n === 1 ? ' note' : ' notes');
  }

  function apply() {
    var visible = 0;
    entries.forEach(function (entry) {
      var tags = (entry.dataset.tags || '').split('|').filter(Boolean);
      var matchesTag = activeTag === 'All' || tags.indexOf(activeTag) >= 0;
      var matchesYear = activeYear === 'All' || entry.dataset.year === activeYear;
      entry.hidden = !(matchesTag && matchesYear);
      if (!entry.hidden) visible += 1;
    });

    if (yearSelect) yearSelect.value = activeYear;

    tagButtons.forEach(function (btn) {
      var selected = btn.dataset.tagFilter === activeTag;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-pressed', String(selected));
    });

    var label = formatCount(visible);
    if (status) status.textContent = label;
    if (countEl) countEl.textContent = label;
    if (empty) empty.hidden = visible !== 0;
  }

  function update() {
    var params = new URLSearchParams(location.search);
    params.delete('tag');
    params.delete('year');
    if (activeTag !== 'All') params.set('tag', activeTag);
    if (activeYear !== 'All') params.set('year', activeYear);
    var search = params.toString();
    history.replaceState(null, '', location.pathname + (search ? '?' + search : '') + '#archive');
    apply();
  }

  tagButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeTag = btn.dataset.tagFilter;
      update();
    });
  });

  if (yearSelect) {
    yearSelect.addEventListener('change', function () {
      activeYear = yearSelect.value;
      update();
    });
  }

  if (emptyReset) {
    emptyReset.addEventListener('click', function () {
      activeTag = 'All';
      activeYear = 'All';
      update();
    });
  }

  apply();
}());
