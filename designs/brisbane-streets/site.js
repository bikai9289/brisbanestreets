// Progressive enhancement: controls tabs, anonymous funnel tracking,
// interactive keybind quick-finder, and 13-mission progress tracker.
(() => {
  // 1. Anonymous, cookie-free funnel tracking (live beacon + local testable bus)
  const VID_KEY = 'bs_vid_v1';
  let vid = '';
  try {
    vid = localStorage.getItem(VID_KEY) || '';
    if (!vid) {
      vid = 'v_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      localStorage.setItem(VID_KEY, vid);
    }
  } catch {
    vid = 'v_' + Math.random().toString(36).slice(2, 10);
  }

  window.__bsEvents = window.__bsEvents || [];
  function track(event, placement = '', detail = '') {
    const payload = {
      event: String(event).slice(0, 40),
      placement: String(placement || '').slice(0, 40),
      detail: String(detail || '').slice(0, 64),
      page: location.pathname.slice(0, 80),
      vid,
    };
    window.__bsEvents.push({ ...payload, ts: Date.now() });
    window.dispatchEvent(new CustomEvent('bs:track', { detail: payload }));
    if (typeof window.gtag === 'function') {
      window.gtag('event', payload.event, { placement: payload.placement, detail: payload.detail });
    }
    if (typeof window.plausible === 'function') {
      window.plausible(payload.event, { props: { placement: payload.placement, detail: payload.detail } });
    }
    if (location.hostname === 'brisbanestreets.online') {
      const json = JSON.stringify(payload);
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/event', new Blob([json], { type: 'text/plain' }));
      } else if (typeof fetch === 'function') {
        fetch('/api/event', { method: 'POST', body: json, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
      }
    }
  }
  window.__bsTrack = track;

  function inferPlacement(link) {
    if (link.dataset.trackPlacement) return link.dataset.trackPlacement;
    if (link.closest('header')) return 'header';
    if (link.closest('footer')) return 'footer';
    if (link.closest('.official-banner')) return 'hero_banner';
    if (link.closest('.play-panel')) return 'play_panel';
    if (link.closest('.end-cta')) return 'end_cta';
    if (link.closest('.destination')) return 'unblocked_destination';
    if (link.closest('#screenshots')) return 'screenshots';
    return 'inline';
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link) return;
    const href = link.getAttribute('href') || '';
    if (href.startsWith('https://brisbane-streets.pages.dev')) {
      track('outbound_play_clicked', inferPlacement(link), href.includes('/safety') ? 'safety' : 'game');
    } else if (href === '#play') {
      track('hero_find_game_clicked', 'hero', 'scroll_to_play');
    }
  });

  document.querySelectorAll('.faq details').forEach((item, index) => {
    item.addEventListener('toggle', () => {
      if (item.open) {
        const q = (item.querySelector('summary')?.textContent || '').replace(/\+\s*$/, '').trim().slice(0, 50);
        track('faq_opened', 'faq_' + (index + 1), q);
      }
    });
  });

  // 2. Controls page accessible tabs (preserved verbatim behavior + funnel hook)
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const tablist = document.querySelector('[role="tablist"]');
  if (tablist) tablist.hidden = false;
  function selectTab(tab, focus = false, userAction = false) {
    if (!tab) return;
    tabs.forEach(item => {
      const active = item === tab;
      item.setAttribute('aria-selected', String(active));
      item.tabIndex = active ? 0 : -1;
      const panel = document.getElementById(item.getAttribute('aria-controls'));
      if (panel) panel.hidden = !active;
    });
    if (focus) tab.focus();
    if (userAction) track('controls_tab_switched', 'controls_tabs', tab.id);
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab, false, true));
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        selectTab(tabs[next], true, true);
      }
    });
  });
  function selectFromHash() {
    if (!tabs.length) return;
    selectTab(document.getElementById(location.hash === '#mobile' ? 'mobile-tab' : 'desktop-tab'));
  }
  selectFromHash();
  window.addEventListener('hashchange', selectFromHash);

  // 3. Interactive Keybind Quick-Finder (Homepage & /controls/)
  document.querySelectorAll('[data-keybind-finder]').forEach(root => {
    const chips = [...root.querySelectorAll('[data-cat]')];
    const search = root.querySelector('[data-keybind-search]');
    const items = [...root.querySelectorAll('[data-keybind-item]')];
    const countEl = root.querySelector('[data-keybind-count]');
    const emptyEl = root.querySelector('[data-keybind-empty]');
    const resetBtn = root.querySelector('[data-keybind-reset]');
    let activeCat = 'all';
    let searchTimer = null;

    function render(announce = false) {
      const q = (search?.value || '').trim().toLowerCase();
      let shown = 0;
      items.forEach(item => {
        const cat = item.dataset.cats || '';
        const text = (item.dataset.search || item.textContent || '').toLowerCase();
        const okCat = activeCat === 'all' || cat.split(',').includes(activeCat);
        const okQuery = !q || text.includes(q);
        const visible = okCat && okQuery;
        item.hidden = !visible;
        if (visible) shown += 1;
      });
      if (countEl) countEl.textContent = `Showing ${shown} of ${items.length} controls`;
      if (emptyEl) emptyEl.hidden = shown > 0;
      if (announce) track('keybind_filter_used', activeCat, q || 'chip');
    }

    chips.forEach(chip => {
      chip.addEventListener('click', () => {
        activeCat = chip.dataset.cat || 'all';
        chips.forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
        render(true);
      });
    });

    if (search) {
      search.addEventListener('input', () => {
        render(false);
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          if (search.value.trim()) track('keybind_filter_used', 'search', search.value.trim().slice(0, 32));
        }, 500);
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        activeCat = 'all';
        if (search) search.value = '';
        chips.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.cat === 'all')));
        render(true);
      });
    }

    render(false);
  });

  // 4. Interactive 13-Mission Progress & Payout Tracker (/missions/)
  const tracker = document.querySelector('[data-mission-tracker]');
  if (tracker) {
    const STORAGE_KEY = 'bs_missions_v1';
    const checks = [...tracker.querySelectorAll('.mission-check')];
    const rows = checks.map(cb => cb.closest('tr'));
    const filterBtns = [...tracker.querySelectorAll('[data-mission-filter]')];
    const searchInput = tracker.querySelector('[data-mission-search]');
    const completedEl = tracker.querySelector('[data-missions-completed]');
    const cashEl = tracker.querySelector('[data-missions-cash]');
    const helmetEl = tracker.querySelector('[data-missions-helmet]');
    const resetBtn = tracker.querySelector('[data-missions-reset]');
    const emptyEl = tracker.querySelector('[data-missions-empty]');

    let activeFilter = 'all';
    const firedMilestones = new Set();

    function loadSaved() {
      try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        return new Set(Array.isArray(parsed) ? parsed : []);
      } catch {
        return new Set();
      }
    }

    function saveSet(set) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
      } catch {}
    }

    const doneSet = loadSaved();
    checks.forEach(cb => {
      cb.checked = doneSet.has(cb.dataset.missionId);
    });

    function updateSummary(fromUser = false) {
      let count = 0;
      let minSum = 0;
      let maxSum = 0;
      let helmetUnlocked = false;

      checks.forEach((cb, i) => {
        const row = rows[i];
        const checked = cb.checked;
        if (row) row.classList.toggle('is-done', checked);
        if (checked) {
          count += 1;
          minSum += Number(cb.dataset.min || 0);
          maxSum += Number(cb.dataset.max || 0);
          if (cb.dataset.missionId === 'swooping-season') helmetUnlocked = true;
        }
      });

      if (completedEl) completedEl.textContent = `${count} / ${checks.length}`;
      if (cashEl) cashEl.textContent = count ? `$${minSum}–$${maxSum}` : '$0';
      if (helmetEl) {
        helmetEl.textContent = helmetUnlocked ? 'Unlocked ✓' : 'Locked (beat Swooping Season)';
        helmetEl.classList.toggle('lime', helmetUnlocked);
      }

      if (fromUser) {
        [1, 3, checks.length].forEach(m => {
          if (count === m && !firedMilestones.has(m)) {
            firedMilestones.add(m);
            track('missions_milestone', 'missions_tracker', `completed_${m}`);
          }
        });
      }
    }

    function applyFilter() {
      const q = (searchInput?.value || '').trim().toLowerCase();
      let shown = 0;
      checks.forEach((cb, i) => {
        const row = rows[i];
        if (!row) return;
        const diff = cb.dataset.difficulty || '';
        const text = (row.textContent || '').toLowerCase();
        const okFilter =
          activeFilter === 'all' ||
          (activeFilter === 'todo' && !cb.checked) ||
          activeFilter === diff;
        const okQuery = !q || text.includes(q);
        const visible = okFilter && okQuery;
        row.hidden = !visible;
        if (visible) shown += 1;
      });
      if (emptyEl) emptyEl.hidden = shown > 0;
    }

    checks.forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) doneSet.add(cb.dataset.missionId);
        else doneSet.delete(cb.dataset.missionId);
        saveSet(doneSet);
        track('mission_toggled', cb.checked ? 'check' : 'uncheck', cb.dataset.missionId);
        updateSummary(true);
        applyFilter();
      });
    });

    filterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.missionFilter || 'all';
        filterBtns.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        applyFilter();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', applyFilter);
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        doneSet.clear();
        saveSet(doneSet);
        checks.forEach(cb => { cb.checked = false; });
        activeFilter = 'all';
        if (searchInput) searchInput.value = '';
        filterBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.missionFilter === 'all')));
        updateSummary(false);
        applyFilter();
        track('mission_toggled', 'reset', 'all');
      });
    }

    updateSummary(false);
    applyFilter();
  }
})();
