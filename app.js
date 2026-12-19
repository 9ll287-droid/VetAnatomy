/* VetAnat — Modular VCI Osteology Study Engine */
(function () {
  'use strict';

  const STORAGE_KEY = 'vetanat_osteology_v1';

  const CHAPTERS = [
    { id: 'osteology', num: '01', name: 'Osteology', active: true, subtitle: '35 MCQs · 15 Tables · 30 Viva · 4 Plates' },
    { id: 'arthrology', num: '02', name: 'Arthrology', active: false, subtitle: 'Drop arthrology_*.json to enable' },
    { id: 'myology', num: '03', name: 'Myology', active: false, subtitle: 'Drop myology_*.json to enable' },
    { id: 'splanchnology', num: '04', name: 'Splanchnology', active: false, subtitle: 'Drop splanchnology_*.json to enable' },
    { id: 'angiology', num: '05', name: 'Angiology', active: false, subtitle: 'Drop angiology_*.json to enable' },
    { id: 'neurology', num: '06', name: 'Neurology', active: false, subtitle: 'Drop neurology_*.json to enable' },
    { id: 'aesthesiology', num: '07', name: 'Aesthesiology', active: false, subtitle: 'Drop aesthesiology_*.json to enable' },
  ];

  const ALL_SPECIES = [
    { key: 'ox', label: 'OX' },
    { key: 'horse', label: 'HORSE' },
    { key: 'dog', label: 'DOG' },
    { key: 'pig', label: 'PIG' },
    { key: 'fowl', label: 'FOWL' },
  ];

  let DATA = { mcqs: [], compare: [], viva: [], spotting: { plates: [], checklists: [] } };

  let persisted = {
    answered: {}, // id -> { chosen, correct }
    mistakes: [], // array of mcq ids
    vivaMastered: [], // array of viva ids
    platesMastered: [], // array of plate ids
    lastMcqIndex: 0,
  };

  let ui = {
    view: 'home', // home | chapter | spotting | compare | mistakes
    chapterTab: 'mcqs', // mcqs | compare | viva | spotting
    mcqTopic: 'All',
    mcqMode: 'practice', // practice | quick10 | mistakes | mock
    mcqQueue: [],
    mcqIdx: 0,
    simpleEnglish: false,
    // Mock exam state
    mockAnswers: {}, // id -> chosen index
    mockSubmitted: false,
    mockSecondsLeft: 900,
    mockTimerId: null,
    // Compare state
    compareSpecies: ['ox', 'horse', 'dog'],
    compareRegion: 'All',
    // Viva state
    vivaTopic: 'All',
    vivaIdx: 0,
    vivaRevealed: false,
    // Spotting state
    plateIdx: 0,
    spotMode: 'study', // study | fill
    activePinId: 1,
    fillInputs: {}, // pinId -> string
    fillChecked: false,
    fillResults: {}, // pinId -> boolean
    wordBankOrder: [],
  };

  /* ---------- Safe Storage ---------- */
  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          persisted = Object.assign(persisted, parsed);
        }
      }
    } catch (_) {
      // Ignore storage errors in sandboxed iframes
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch (_) {
      // Ignore storage errors
    }
  }

  /* ---------- Utilities ---------- */
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normText(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  /* ---------- Data Loader ---------- */
  async function loadData() {
    if (window.__VETANAT_DATA__) {
      DATA = window.__VETANAT_DATA__;
      return;
    }
    const [mcqs, compare, viva, spotting] = await Promise.all([
      fetch('./data/osteology_mcqs.json').then((r) => r.json()),
      fetch('./data/osteology_compare.json').then((r) => r.json()),
      fetch('./data/osteology_viva.json').then((r) => r.json()),
      fetch('./data/osteology_spotting.json').then((r) => r.json()),
    ]);
    DATA = { mcqs, compare, viva, spotting };
  }

  /* ---------- Header & Progress ---------- */
  function updateHeaderStats() {
    const answeredKeys = Object.keys(persisted.answered);
    const totalDone = answeredKeys.length;
    const totalCorrect = answeredKeys.filter((k) => persisted.answered[k].correct).length;
    const acc = totalDone > 0 ? Math.round((totalCorrect / totalDone) * 100) : 0;

    const accBadge = document.getElementById('accBadge');
    const streakBadge = document.getElementById('streakBadge');
    const chapterPctBadge = document.getElementById('chapterPctBadge');
    const mistakesNavCount = document.getElementById('mistakesNavCount');

    if (accBadge) accBadge.textContent = `${acc}% ACC`;
    if (streakBadge) streakBadge.textContent = `${totalDone}/${DATA.mcqs.length}`;
    const pct = DATA.mcqs.length ? Math.round((totalDone / DATA.mcqs.length) * 100) : 0;
    if (chapterPctBadge) chapterPctBadge.textContent = `${pct}%`;
    if (mistakesNavCount) mistakesNavCount.textContent = String(persisted.mistakes.length);
  }

  /* ---------- Navigation ---------- */
  function setView(viewName) {
    stopMockTimer();
    ui.view = viewName;
    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });
    const navKey = viewName === 'chapter' ? 'home' : viewName;
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === navKey);
    });

    if (viewName === 'home') renderHome();
    if (viewName === 'chapter') renderChapterTab();
    if (viewName === 'spotting') renderSpotting(document.getElementById('standaloneSpottingMount'));
    if (viewName === 'compare') renderCompare(document.getElementById('standaloneCompareMount'));
    if (viewName === 'mistakes') renderMistakes();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openOsteology(tabName) {
    ui.chapterTab = tabName || 'mcqs';
    setView('chapter');
  }

  /* ---------- Home View ---------- */
  function renderHome() {
    const list = document.getElementById('chapterList');
    if (!list) return;
    const doneCount = Object.keys(persisted.answered).length;
    const pct = DATA.mcqs.length ? Math.round((doneCount / DATA.mcqs.length) * 100) : 0;

    list.innerHTML = CHAPTERS.map((ch) => {
      const chPct = ch.active ? pct : 0;
      const badge = ch.active
        ? `<span class="badge-mono active-badge">${doneCount}/${DATA.mcqs.length}</span>`
        : `<span class="badge-mono">JSON Ready</span>`;
      return `
        <button type="button" class="chapter-row ${ch.active ? 'active-chapter' : 'locked-chapter'}" data-chapter="${ch.id}">
          <div class="chapter-left">
            <div class="chapter-name-line">
              <span class="chapter-num">${ch.num}</span>
              <span class="chapter-name">${esc(ch.name)}</span>
            </div>
            <div class="chapter-counts">${esc(ch.subtitle)}</div>
            <div class="progress-track"><div class="progress-fill" style="width:${chPct}%"></div></div>
          </div>
          ${badge}
        </button>
      `;
    }).join('');
  }

  /* ---------- Chapter Tabs ---------- */
  function renderChapterTab() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === ui.chapterTab);
    });
    ['mcqs', 'compare', 'viva', 'spotting'].forEach((t) => {
      const panel = document.getElementById(`tab-${t}`);
      if (panel) panel.style.display = t === ui.chapterTab ? 'block' : 'none';
    });

    if (ui.chapterTab === 'mcqs') renderMcqPanel();
    if (ui.chapterTab === 'compare') renderCompare(document.getElementById('tab-compare'));
    if (ui.chapterTab === 'viva') renderViva();
    if (ui.chapterTab === 'spotting') renderSpotting(document.getElementById('tab-spotting'));
  }

  /* ---------- MCQ Engine (Practice, Quick 10, Retry Mistakes, Timed Mock) ---------- */
  function buildPracticeQueue(topic) {
    const filtered = topic === 'All' ? DATA.mcqs : DATA.mcqs.filter((q) => q.topic === topic);
    ui.mcqQueue = filtered.map((q) => q.id);
    ui.mcqIdx = 0;
  }

  function startQuick10() {
    ui.mcqMode = 'quick10';
    ui.mcqTopic = 'All';
    ui.mcqQueue = shuffle(DATA.mcqs.map((q) => q.id)).slice(0, 10);
    ui.mcqIdx = 0;
    openOsteology('mcqs');
    showToast('Quick 10 started');
  }

  function startMockTest() {
    stopMockTimer();
    ui.mcqMode = 'mock';
    ui.mcqQueue = shuffle(DATA.mcqs.map((q) => q.id)).slice(0, Math.min(20, DATA.mcqs.length));
    ui.mcqIdx = 0;
    ui.mockAnswers = {};
    ui.mockSubmitted = false;
    ui.mockSecondsLeft = 15 * 60;
    openOsteology('mcqs');
    ui.mockTimerId = setInterval(() => {
      if (ui.mcqMode !== 'mock' || ui.mockSubmitted) {
        stopMockTimer();
        return;
      }
      ui.mockSecondsLeft -= 1;
      const timerEl = document.getElementById('mockTimerDisplay');
      if (timerEl) timerEl.textContent = formatTime(Math.max(0, ui.mockSecondsLeft));
      if (ui.mockSecondsLeft <= 0) {
        submitMockTest();
      }
    }, 1000);
  }

  function stopMockTimer() {
    if (ui.mockTimerId) {
      clearInterval(ui.mockTimerId);
      ui.mockTimerId = null;
    }
  }

  function submitMockTest() {
    stopMockTimer();
    ui.mockSubmitted = true;
    ui.mcqQueue.forEach((id) => {
      const q = DATA.mcqs.find((m) => m.id === id);
      if (!q) return;
      const chosen = ui.mockAnswers[id];
      const isRight = chosen === q.answer;
      if (chosen !== undefined) {
        persisted.answered[id] = { chosen, correct: isRight };
      }
      if (!isRight && !persisted.mistakes.includes(id)) {
        persisted.mistakes.push(id);
      } else if (isRight) {
        persisted.mistakes = persisted.mistakes.filter((mId) => mId !== id);
      }
    });
    saveState();
    updateHeaderStats();
    renderMcqPanel();
  }

  function startMistakesRetry() {
    if (!persisted.mistakes.length) {
      showToast('No saved mistakes');
      return;
    }
    ui.mcqMode = 'mistakes';
    ui.mcqQueue = persisted.mistakes.slice();
    ui.mcqIdx = 0;
    openOsteology('mcqs');
  }

  function renderMcqPanel() {
    const mount = document.getElementById('tab-mcqs');
    if (!mount) return;

    if (ui.mcqMode === 'mock') {
      renderMockExam(mount);
      return;
    }

    if (!ui.mcqQueue.length) {
      buildPracticeQueue(ui.mcqTopic);
    }

    const topics = ['All', 'General', 'Forelimb', 'Hindlimb', 'Skull', 'Vertebrae', 'Thorax'];
    const currentId = ui.mcqQueue[ui.mcqIdx] || ui.mcqQueue[0];
    const q = DATA.mcqs.find((item) => item.id === currentId);
    if (!q) {
      mount.innerHTML = `<div class="empty-box">No questions in this filter.</div>`;
      return;
    }

    const prevAns = persisted.answered[q.id];
    const isAnswered = ui.mcqMode === 'mistakes' ? false : Boolean(prevAns);
    const chosenIdx = isAnswered ? prevAns.chosen : null;

    const modeBanner =
      ui.mcqMode === 'quick10'
        ? `<div class="exam-bar"><span class="mono" style="font-size:12px;font-weight:700;">QUICK 10 MODE</span><button type="button" class="btn-secondary btn-sm" id="exitSpecialMcqBtn">All MCQs</button></div>`
        : ui.mcqMode === 'mistakes'
        ? `<div class="exam-bar"><span class="mono" style="font-size:12px;font-weight:700;">RETRY MISTAKES</span><button type="button" class="btn-secondary btn-sm" id="exitSpecialMcqBtn">All MCQs</button></div>`
        : `<div class="chip-row" id="mcqTopicChips">
            ${topics
              .map(
                (t) =>
                  `<button type="button" class="chip ${ui.mcqTopic === t ? 'active' : ''}" data-topic="${t}">${t}</button>`
              )
              .join('')}
            <button type="button" class="chip" id="launchMockFromTab" style="border-color:var(--accent);color:var(--accent);">Mock Test</button>
          </div>`;

    const letters = ['A', 'B', 'C', 'D'];
    const optionsHtml = q.options
      .map((opt, idx) => {
        let cls = 'opt-btn';
        if (isAnswered) {
          if (idx === q.answer) cls += ' correct';
          else if (idx === chosenIdx) cls += ' wrong';
        }
        return `
          <button type="button" class="${cls}" data-opt="${idx}" ${isAnswered ? 'disabled' : ''}>
            <span class="opt-letter">${letters[idx]}</span>
            <span>${esc(opt)}</span>
          </button>
        `;
      })
      .join('');

    let explainHtml = '';
    if (isAnswered) {
      const isRight = chosenIdx === q.answer;
      const bodyText = ui.simpleEnglish ? q.simpleEnglish : q.explanation;
      explainHtml = `
        <div class="mcq-explain">
          <div class="explain-head">
            <span class="explain-status ${isRight ? 'ok' : 'err'}">${isRight ? 'Correct' : 'Wrong · Saved to Mistakes'}</span>
            <button type="button" class="simple-toggle ${ui.simpleEnglish ? 'on' : ''}" id="simpleEnglishBtn">Simple English</button>
          </div>
          <div>${esc(bodyText)}</div>
        </div>
      `;
    }

    mount.innerHTML = `
      ${modeBanner}
      <div class="card">
        <div class="mcq-meta">
          <span class="mcq-qnum">Q${String(ui.mcqIdx + 1).padStart(2, '0')} / ${String(ui.mcqQueue.length).padStart(2, '0')} · ${esc(q.topic)}</span>
          <span class="species-tag">${esc(q.species)}</span>
        </div>
        <p class="mcq-stem">${esc(q.q)}</p>
        <div class="mcq-options" id="mcqOptions">${optionsHtml}</div>
        ${explainHtml}
        <div class="mcq-nav">
          <button type="button" class="btn-secondary btn-sm" id="prevMcqBtn" ${ui.mcqIdx === 0 ? 'disabled' : ''}>Prev</button>
          <button type="button" class="btn-ghost btn-sm" id="resetOneMcqBtn">Retry Q</button>
          <button type="button" class="btn-primary btn-sm" id="nextMcqBtn">${ui.mcqIdx === ui.mcqQueue.length - 1 ? 'First Q' : 'Next Q'}</button>
        </div>
      </div>
    `;
  }

  function renderMockExam(mount) {
    if (ui.mockSubmitted) {
      let correctCount = 0;
      const byTopic = {};
      ui.mcqQueue.forEach((id) => {
        const q = DATA.mcqs.find((m) => m.id === id);
        if (!q) return;
        if (!byTopic[q.topic]) byTopic[q.topic] = { total: 0, right: 0 };
        byTopic[q.topic].total += 1;
        if (ui.mockAnswers[id] === q.answer) {
          correctCount += 1;
          byTopic[q.topic].right += 1;
        }
      });
      const total = ui.mcqQueue.length;
      const pct = total ? Math.round((correctCount / total) * 100) : 0;
      const wrongCount = total - correctCount;
      const targetMsg = pct >= 90 ? '90%+ VCI Target Met' : `Need ${Math.max(0, Math.ceil(total * 0.9) - correctCount)} more for 90%`;

      const topicRows = Object.keys(byTopic)
        .map((t) => {
          const r = byTopic[t];
          return `<div class="pin-row" style="justify-content:space-between;"><span>${esc(t)}</span><span class="mono" style="font-weight:700;">${r.right}/${r.total}</span></div>`;
        })
        .join('');

      mount.innerHTML = `
        <div class="card">
          <div class="section-head" style="margin-bottom:6px;">
            <h3 class="section-title">Score Report</h3>
            <span class="badge-mono active-badge">${esc(targetMsg)}</span>
          </div>
          <div class="score-grid">
            <div class="score-cell"><div class="score-num">${pct}%</div><div class="score-lbl">Score</div></div>
            <div class="score-cell"><div class="score-num" style="color:var(--ok-text);">${correctCount}</div><div class="score-lbl">Correct</div></div>
            <div class="score-cell"><div class="score-num" style="color:var(--err-text);">${wrongCount}</div><div class="score-lbl">Wrong</div></div>
          </div>
          <div class="pin-list" style="margin-bottom:14px;">${topicRows}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn-primary btn-sm" id="reviewMockMistakesBtn">Retry Wrong</button>
            <button type="button" class="btn-secondary btn-sm" id="retakeMockBtn">New Test</button>
            <button type="button" class="btn-ghost btn-sm" id="exitSpecialMcqBtn">All MCQs</button>
          </div>
        </div>
      `;
      return;
    }

    const qId = ui.mcqQueue[ui.mcqIdx];
    const q = DATA.mcqs.find((m) => m.id === qId);
    const chosen = ui.mockAnswers[qId];
    const answeredTotal = Object.keys(ui.mockAnswers).length;
    const letters = ['A', 'B', 'C', 'D'];

    const opts = q.options
      .map(
        (opt, idx) => `
      <button type="button" class="opt-btn ${chosen === idx ? 'selected' : ''}" data-mock-opt="${idx}">
        <span class="opt-letter">${letters[idx]}</span>
        <span>${esc(opt)}</span>
      </button>
    `
      )
      .join('');

    const dots = ui.mcqQueue
      .map((id, i) => {
        let cls = 'q-dot';
        if (i === ui.mcqIdx) cls += ' current';
        if (ui.mockAnswers[id] !== undefined) cls += ' answered';
        return `<button type="button" class="${cls}" data-mock-jump="${i}">${i + 1}</button>`;
      })
      .join('');

    mount.innerHTML = `
      <div class="exam-bar">
        <span class="mono" style="font-size:12px;font-weight:700;">MOCK TEST · ${answeredTotal}/${ui.mcqQueue.length}</span>
        <span class="timer-box" id="mockTimerDisplay">${formatTime(ui.mockSecondsLeft)}</span>
        <button type="button" class="btn-primary btn-sm" id="submitMockBtn">Submit Test</button>
      </div>
      <div class="card">
        <div class="mcq-meta">
          <span class="mcq-qnum">Q${String(ui.mcqIdx + 1).padStart(2, '0')} / ${ui.mcqQueue.length} · ${esc(q.topic)}</span>
          <span class="species-tag">${esc(q.species)}</span>
        </div>
        <p class="mcq-stem">${esc(q.q)}</p>
        <div class="mcq-options">${opts}</div>
        <div class="mcq-nav">
          <button type="button" class="btn-secondary btn-sm" id="prevMcqBtn" ${ui.mcqIdx === 0 ? 'disabled' : ''}>Prev</button>
          <button type="button" class="btn-ghost btn-sm" id="exitSpecialMcqBtn">Exit Test</button>
          <button type="button" class="btn-primary btn-sm" id="nextMcqBtn">${ui.mcqIdx === ui.mcqQueue.length - 1 ? 'Finish' : 'Next Q'}</button>
        </div>
        <div class="q-dots">${dots}</div>
      </div>
    `;
  }

  /* ---------- Compare Table ---------- */
  function renderCompare(mount) {
    if (!mount) return;
    const regions = ['All', 'General', 'Forelimb', 'Hindlimb', 'Axial'];
    const rows =
      ui.compareRegion === 'All'
        ? DATA.compare
        : DATA.compare.filter((r) => r.region === ui.compareRegion);

    const activeSpecies = ALL_SPECIES.filter((s) => ui.compareSpecies.includes(s.key));

    const speciesChips = ALL_SPECIES.map((s) => {
      const on = ui.compareSpecies.includes(s.key);
      return `<button type="button" class="chip species-chip ${on ? 'active' : ''}" data-species="${s.key}">${s.label}</button>`;
    }).join('');

    const regionChips = regions
      .map(
        (r) =>
          `<button type="button" class="chip ${ui.compareRegion === r ? 'active' : ''}" data-region="${r}">${r}</button>`
      )
      .join('');

    const headCols = activeSpecies
      .map((s) => `<th class="${s.key === 'ox' ? 'ox-col' : ''}">${s.label}</th>`)
      .join('');

    const bodyRows = rows
      .map((row) => {
        const cells = activeSpecies
          .map((s) => `<td class="${s.key === 'ox' ? 'ox-col' : ''}">${esc(row[s.key])}</td>`)
          .join('');
        return `<tr><td class="struct-col">${esc(row.structure)}</td>${cells}</tr>`;
      })
      .join('');

    mount.innerHTML = `
      <div class="chip-row" aria-label="Species Filter">${speciesChips}</div>
      <div class="chip-row" aria-label="Region Filter">${regionChips}</div>
      <div class="table-wrap">
        <table class="compare-table">
          <thead>
            <tr>
              <th class="struct-col">Structure</th>
              ${headCols}
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;
  }

  /* ---------- Viva Bank ---------- */
  function renderViva() {
    const mount = document.getElementById('tab-viva');
    if (!mount) return;
    const topics = ['All', 'General', 'Forelimb', 'Hindlimb', 'Skull', 'Vertebrae', 'Thorax'];
    const list = ui.vivaTopic === 'All' ? DATA.viva : DATA.viva.filter((v) => v.topic === ui.vivaTopic);
    if (!list.length) return;
    if (ui.vivaIdx >= list.length) ui.vivaIdx = 0;

    const item = list[ui.vivaIdx];
    const mastered = persisted.vivaMastered.includes(item.id);

    const chips = topics
      .map(
        (t) =>
          `<button type="button" class="chip ${ui.vivaTopic === t ? 'active' : ''}" data-viva-topic="${t}">${t}</button>`
      )
      .join('');

    mount.innerHTML = `
      <div class="chip-row">${chips}</div>
      <div class="viva-card">
        <div class="mcq-meta" style="margin:0;">
          <span class="mcq-qnum">CARD ${String(ui.vivaIdx + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')} · ${esc(item.topic)}</span>
          <span class="badge-mono ${mastered ? 'active-badge' : ''}">${mastered ? 'Mastered' : `${persisted.vivaMastered.length}/${DATA.viva.length} Known`}</span>
        </div>
        <p class="viva-q">${esc(item.q)}</p>
        <div class="viva-answer-box ${ui.vivaRevealed ? '' : 'hidden'}">${esc(item.a)}</div>
        <div class="viva-actions">
          ${
            !ui.vivaRevealed
              ? `<button type="button" class="btn-primary" id="revealVivaBtn" style="flex:1;">Reveal Answer</button>`
              : `<button type="button" class="btn-primary btn-sm" id="vivaGotItBtn" style="flex:1;">Got It</button>
                 <button type="button" class="btn-secondary btn-sm" id="vivaReviewBtn" style="flex:1;">Review Again</button>`
          }
        </div>
        <div class="mcq-nav" style="margin-top:4px;">
          <button type="button" class="btn-secondary btn-sm" id="prevVivaBtn" ${ui.vivaIdx === 0 ? 'disabled' : ''}>Prev</button>
          <button type="button" class="btn-secondary btn-sm" id="nextVivaBtn">Next Card</button>
        </div>
      </div>
    `;
  }

  /* ---------- Spotting (AI Plates + Blank-and-Fill Memorizer + 5-Second ID) ---------- */
  function initPlateState(idx) {
    ui.plateIdx = idx;
    const plate = DATA.spotting.plates[idx];
    ui.activePinId = plate.pins[0].id;
    ui.fillInputs = {};
    ui.fillChecked = false;
    ui.fillResults = {};
    ui.wordBankOrder = shuffle(plate.pins.map((p) => p.label));
  }

  function checkLabelMatch(input, pin) {
    const val = normText(input);
    if (!val) return false;
    if (val === normText(pin.label)) return true;
    return (pin.aliases || []).some((al) => normText(al) === val);
  }

  function renderSpotting(mount) {
    if (!mount) return;
    const plates = DATA.spotting.plates || [];
    if (!plates.length) return;
    const plate = plates[ui.plateIdx] || plates[0];
    if (!ui.wordBankOrder.length) {
      ui.wordBankOrder = shuffle(plate.pins.map((p) => p.label));
    }

    const plateChips = plates
      .map(
        (p, i) =>
          `<button type="button" class="chip ${i === ui.plateIdx ? 'active' : ''}" data-plate-idx="${i}">${esc(p.title)}</button>`
      )
      .join('');

    const pinDots = plate.pins
      .map((pin) => {
        let cls = 'pin-dot';
        if (pin.id === ui.activePinId) cls += ' active';
        if (ui.spotMode === 'fill') {
          if (ui.fillChecked) {
            cls += ui.fillResults[pin.id] ? ' correct' : ' wrong';
          } else if (ui.fillInputs[pin.id]) {
            cls += ' filled';
          }
        }
        return `<button type="button" class="${cls}" style="left:${pin.x}%;top:${pin.y}%;" data-pin-id="${pin.id}" aria-label="Pin ${pin.id}">${pin.id}</button>`;
      })
      .join('');

    const activePin = plate.pins.find((p) => p.id === ui.activePinId) || plate.pins[0];

    let rightColHtml = '';
    if (ui.spotMode === 'study') {
      const rows = plate.pins
        .map(
          (pin) => `
        <button type="button" class="pin-row ${pin.id === ui.activePinId ? 'active' : ''}" data-pin-id="${pin.id}" style="width:100%;text-align:left;">
          <span class="pin-num">${pin.id}</span>
          <span style="font-weight:600;">${esc(pin.label)}</span>
        </button>
      `
        )
        .join('');

      rightColHtml = `
        <div class="pin-detail-card" style="margin-top:0;margin-bottom:10px;">
          <div class="mono" style="font-size:11px;font-weight:700;color:var(--accent);">PIN ${activePin.id} · ${esc(plate.view)}</div>
          <div style="font-weight:700;font-size:15px;margin:2px 0;">${esc(activePin.label)}</div>
          <div style="color:var(--muted);">${esc(activePin.simple)}</div>
        </div>
        <div class="pin-list">${rows}</div>
      `;
    } else {
      // Blank-and-Fill Memorizer
      const usedSet = new Set(Object.values(ui.fillInputs).map((v) => normText(v)).filter(Boolean));
      const bankChips = ui.wordBankOrder
        .map((lbl) => {
          const used = usedSet.has(normText(lbl));
          return `<button type="button" class="bank-chip ${used ? 'used' : ''}" data-bank-word="${esc(lbl)}">${esc(lbl)}</button>`;
        })
        .join('');

      const scoreCount = ui.fillChecked
        ? plate.pins.filter((p) => ui.fillResults[p.id]).length
        : 0;

      const fillRows = plate.pins
        .map((pin) => {
          const val = ui.fillInputs[pin.id] || '';
          let rowCls = 'pin-row';
          if (pin.id === ui.activePinId) rowCls += ' active';
          if (ui.fillChecked) rowCls += ui.fillResults[pin.id] ? ' correct' : ' wrong';

          const correction =
            ui.fillChecked && !ui.fillResults[pin.id]
              ? `<span class="mono" style="font-size:11px;color:var(--err-text);font-weight:600;">${esc(pin.label)}</span>`
              : '';

          return `
            <div class="${rowCls}" data-pin-id="${pin.id}">
              <span class="pin-num">${pin.id}</span>
              <input type="text" class="pin-input" data-fill-input="${pin.id}" value="${esc(val)}" placeholder="Tap word or type..." aria-label="Label ${pin.id}" />
              ${correction}
            </div>
          `;
        })
        .join('');

      rightColHtml = `
        <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">
          Tap a blank slot (active: <strong class="mono">#${ui.activePinId}</strong>), then tap a term below or type it.
        </div>
        <div class="word-bank">${bankChips}</div>
        <div class="pin-list">${fillRows}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center;">
          <button type="button" class="btn-primary btn-sm" id="checkLabelsBtn">Check Answers</button>
          <button type="button" class="btn-secondary btn-sm" id="hintLabelBtn">Show Hint</button>
          <button type="button" class="btn-ghost btn-sm" id="resetLabelsBtn">Reset Pins</button>
          ${ui.fillChecked ? `<span class="badge-mono active-badge">${scoreCount}/${plate.pins.length} Correct</span>` : ''}
        </div>
      `;
    }

    const checklistsHtml = (DATA.spotting.checklists || [])
      .map(
        (c) => `
      <div class="spot-card">
        <div class="spot-card-head">
          <strong style="font-size:14px;">${esc(c.bone)}</strong>
          <span class="species-tag">${esc(c.species)}</span>
        </div>
        <ul>${c.landmarks.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      </div>
    `
      )
      .join('');

    mount.innerHTML = `
      <div class="chip-row">${plateChips}</div>
      <div class="card">
        <div class="section-head" style="margin-bottom:10px;">
          <div>
            <strong style="font-size:15px;">${esc(plate.title)}</strong>
            <span class="mono" style="font-size:11px;color:var(--muted);margin-left:6px;">${esc(plate.view)}</span>
          </div>
          <div class="mode-switch" role="group" aria-label="Label Mode">
            <button type="button" class="${ui.spotMode === 'study' ? 'active' : ''}" data-spot-mode="study">Study Labels</button>
            <button type="button" class="${ui.spotMode === 'fill' ? 'active' : ''}" data-spot-mode="fill">Fill Labels</button>
          </div>
        </div>
        <div class="spotting-layout">
          <div>
            <div class="plate-stage">
              <img src="${esc(plate.image)}" alt="${esc(plate.title)} ${esc(plate.view)}" />
              ${pinDots}
            </div>
            <div class="pin-detail-card" style="background:var(--bg);border-color:var(--border);">
              <strong class="mono" style="font-size:11px;color:var(--accent);">EXAM TIP:</strong>
              <span>${esc(plate.examTip)}</span>
            </div>
          </div>
          <div>${rightColHtml}</div>
        </div>
      </div>

      <div class="section-head" style="margin-top:20px;">
        <div>
          <h3 class="section-title">5-Second ID</h3>
          <p class="section-sub">Practical exam spotting tricks</p>
        </div>
      </div>
      <div class="checklist-grid">${checklistsHtml}</div>
    `;
  }

  /* ---------- Mistakes Vault ---------- */
  function renderMistakes() {
    const mount = document.getElementById('mistakesMount');
    if (!mount) return;
    if (!persisted.mistakes.length) {
      mount.innerHTML = `<div class="empty-box">No wrong MCQs saved yet. Missed questions appear here automatically.</div>`;
      return;
    }

    mount.innerHTML = persisted.mistakes
      .map((id) => {
        const q = DATA.mcqs.find((m) => m.id === id);
        if (!q) return '';
        return `
          <div class="card">
            <div class="mcq-meta">
              <span class="mcq-qnum">${esc(q.topic)} · ${esc(q.species)}</span>
              <button type="button" class="btn-secondary btn-sm" data-remove-mistake="${esc(q.id)}">Mark Mastered</button>
            </div>
            <p class="mcq-stem" style="margin-bottom:8px;">${esc(q.q)}</p>
            <div class="mcq-explain" style="margin-top:0;">
              <div style="font-weight:600;color:var(--ok-text);margin-bottom:4px;">Answer: ${esc(q.options[q.answer])}</div>
              <div style="color:var(--muted);">${esc(q.simpleEnglish)}</div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  /* ---------- Event Delegation ---------- */
  function bindEvents() {
    document.getElementById('brandHomeBtn').addEventListener('click', () => setView('home'));
    document.getElementById('backHomeBtn').addEventListener('click', () => setView('home'));
    document.getElementById('quick10Btn').addEventListener('click', startQuick10);
    document.getElementById('startMockBtn').addEventListener('click', startMockTest);
    document.getElementById('resumeBtn').addEventListener('click', () => {
      ui.mcqMode = 'practice';
      ui.mcqTopic = 'All';
      buildPracticeQueue('All');
      ui.mcqIdx = Math.min(persisted.lastMcqIndex || 0, Math.max(0, ui.mcqQueue.length - 1));
      openOsteology('mcqs');
    });
    document.getElementById('retryMistakesBtn').addEventListener('click', startMistakesRetry);
    document.getElementById('clearMistakesBtn').addEventListener('click', () => {
      persisted.mistakes = [];
      saveState();
      updateHeaderStats();
      renderMistakes();
      showToast('Mistakes cleared');
    });

    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => setView(btn.getAttribute('data-nav')));
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopMockTimer();
        ui.chapterTab = btn.getAttribute('data-tab');
        renderChapterTab();
      });
    });

    // Global delegated clicks inside <main>
    const main = document.querySelector('.app-main');
    main.addEventListener('click', (e) => {
      const target = e.target.closest('button, [data-pin-id]');
      if (!target) return;

      // Chapter row
      const chId = target.getAttribute('data-chapter');
      if (chId) {
        if (chId === 'osteology') {
          ui.mcqMode = 'practice';
          openOsteology('mcqs');
        } else {
          showToast('Add chapter JSON in /data/ to unlock');
        }
        return;
      }

      // MCQ topic chip
      const topic = target.getAttribute('data-topic');
      if (topic) {
        ui.mcqMode = 'practice';
        ui.mcqTopic = topic;
        buildPracticeQueue(topic);
        renderMcqPanel();
        return;
      }

      if (target.id === 'launchMockFromTab' || target.id === 'retakeMockBtn') {
        startMockTest();
        return;
      }

      if (target.id === 'exitSpecialMcqBtn') {
        stopMockTimer();
        ui.mcqMode = 'practice';
        buildPracticeQueue(ui.mcqTopic);
        renderMcqPanel();
        return;
      }

      if (target.id === 'submitMockBtn') {
        submitMockTest();
        return;
      }

      if (target.id === 'reviewMockMistakesBtn') {
        startMistakesRetry();
        return;
      }

      // Mock option select
      const mockOpt = target.getAttribute('data-mock-opt');
      if (mockOpt !== null) {
        const qId = ui.mcqQueue[ui.mcqIdx];
        ui.mockAnswers[qId] = Number(mockOpt);
        renderMcqPanel();
        return;
      }

      const mockJump = target.getAttribute('data-mock-jump');
      if (mockJump !== null) {
        ui.mcqIdx = Number(mockJump);
        renderMcqPanel();
        return;
      }

      // Practice MCQ option click
      const optAttr = target.getAttribute('data-opt');
      if (optAttr !== null) {
        const chosen = Number(optAttr);
        const qId = ui.mcqQueue[ui.mcqIdx];
        const q = DATA.mcqs.find((m) => m.id === qId);
        if (!q) return;
        const isRight = chosen === q.answer;
        persisted.answered[q.id] = { chosen, correct: isRight };
        persisted.lastMcqIndex = ui.mcqIdx;
        if (!isRight && !persisted.mistakes.includes(q.id)) {
          persisted.mistakes.push(q.id);
        } else if (isRight && ui.mcqMode === 'mistakes') {
          persisted.mistakes = persisted.mistakes.filter((id) => id !== q.id);
        }
        saveState();
        updateHeaderStats();
        renderMcqPanel();
        return;
      }

      if (target.id === 'simpleEnglishBtn') {
        ui.simpleEnglish = !ui.simpleEnglish;
        renderMcqPanel();
        return;
      }

      if (target.id === 'resetOneMcqBtn') {
        const qId = ui.mcqQueue[ui.mcqIdx];
        delete persisted.answered[qId];
        saveState();
        updateHeaderStats();
        renderMcqPanel();
        return;
      }

      if (target.id === 'prevMcqBtn') {
        if (ui.mcqIdx > 0) {
          ui.mcqIdx -= 1;
          renderMcqPanel();
        }
        return;
      }

      if (target.id === 'nextMcqBtn') {
        if (ui.mcqMode === 'mock' && ui.mcqIdx === ui.mcqQueue.length - 1) {
          submitMockTest();
          return;
        }
        ui.mcqIdx = ui.mcqIdx < ui.mcqQueue.length - 1 ? ui.mcqIdx + 1 : 0;
        renderMcqPanel();
        return;
      }

      // Compare species chips
      const sp = target.getAttribute('data-species');
      if (sp) {
        const exists = ui.compareSpecies.includes(sp);
        if (exists && ui.compareSpecies.length <= 2) {
          showToast('Keep at least 2 species');
          return;
        }
        ui.compareSpecies = exists
          ? ui.compareSpecies.filter((s) => s !== sp)
          : ALL_SPECIES.map((x) => x.key).filter((k) => ui.compareSpecies.includes(k) || k === sp);
        renderCompare(ui.view === 'compare' ? document.getElementById('standaloneCompareMount') : document.getElementById('tab-compare'));
        return;
      }

      const reg = target.getAttribute('data-region');
      if (reg) {
        ui.compareRegion = reg;
        renderCompare(ui.view === 'compare' ? document.getElementById('standaloneCompareMount') : document.getElementById('tab-compare'));
        return;
      }

      // Viva controls
      const vTopic = target.getAttribute('data-viva-topic');
      if (vTopic) {
        ui.vivaTopic = vTopic;
        ui.vivaIdx = 0;
        ui.vivaRevealed = false;
        renderViva();
        return;
      }

      if (target.id === 'revealVivaBtn') {
        ui.vivaRevealed = true;
        renderViva();
        return;
      }

      if (target.id === 'vivaGotItBtn' || target.id === 'vivaReviewBtn') {
        const list = ui.vivaTopic === 'All' ? DATA.viva : DATA.viva.filter((v) => v.topic === ui.vivaTopic);
        const item = list[ui.vivaIdx];
        if (item) {
          if (target.id === 'vivaGotItBtn' && !persisted.vivaMastered.includes(item.id)) {
            persisted.vivaMastered.push(item.id);
          } else if (target.id === 'vivaReviewBtn') {
            persisted.vivaMastered = persisted.vivaMastered.filter((id) => id !== item.id);
          }
          saveState();
        }
        ui.vivaIdx = (ui.vivaIdx + 1) % list.length;
        ui.vivaRevealed = false;
        renderViva();
        return;
      }

      if (target.id === 'prevVivaBtn') {
        if (ui.vivaIdx > 0) {
          ui.vivaIdx -= 1;
          ui.vivaRevealed = false;
          renderViva();
        }
        return;
      }

      if (target.id === 'nextVivaBtn') {
        const list = ui.vivaTopic === 'All' ? DATA.viva : DATA.viva.filter((v) => v.topic === ui.vivaTopic);
        ui.vivaIdx = (ui.vivaIdx + 1) % list.length;
        ui.vivaRevealed = false;
        renderViva();
        return;
      }

      // Spotting controls
      const plateAttr = target.getAttribute('data-plate-idx');
      if (plateAttr !== null) {
        initPlateState(Number(plateAttr));
        renderSpotting(ui.view === 'spotting' ? document.getElementById('standaloneSpottingMount') : document.getElementById('tab-spotting'));
        return;
      }

      const spotMode = target.getAttribute('data-spot-mode');
      if (spotMode) {
        ui.spotMode = spotMode;
        renderSpotting(ui.view === 'spotting' ? document.getElementById('standaloneSpottingMount') : document.getElementById('tab-spotting'));
        return;
      }

      const bankWord = target.getAttribute('data-bank-word');
      if (bankWord) {
        ui.fillInputs[ui.activePinId] = bankWord;
        ui.fillChecked = false;
        // Advance activePinId to next blank pin automatically
        const plate = DATA.spotting.plates[ui.plateIdx];
        const nextBlank = plate.pins.find((p) => !ui.fillInputs[p.id]);
        if (nextBlank) ui.activePinId = nextBlank.id;
        renderSpotting(ui.view === 'spotting' ? document.getElementById('standaloneSpottingMount') : document.getElementById('tab-spotting'));
        return;
      }

      if (target.id === 'checkLabelsBtn') {
        const plate = DATA.spotting.plates[ui.plateIdx];
        ui.fillResults = {};
        let right = 0;
        plate.pins.forEach((pin) => {
          const ok = checkLabelMatch(ui.fillInputs[pin.id] || '', pin);
          ui.fillResults[pin.id] = ok;
          if (ok) right += 1;
        });
        ui.fillChecked = true;
        if (right === plate.pins.length && !persisted.platesMastered.includes(plate.id)) {
          persisted.platesMastered.push(plate.id);
          saveState();
        }
        showToast(`${right}/${plate.pins.length} labels correct`);
        renderSpotting(ui.view === 'spotting' ? document.getElementById('standaloneSpottingMount') : document.getElementById('tab-spotting'));
        return;
      }

      if (target.id === 'hintLabelBtn') {
        const plate = DATA.spotting.plates[ui.plateIdx];
        const targetPin = plate.pins.find((p) => !checkLabelMatch(ui.fillInputs[p.id] || '', p));
        if (targetPin) {
          ui.fillInputs[targetPin.id] = targetPin.label;
          ui.activePinId = targetPin.id;
          ui.fillChecked = false;
          showToast(`Hint filled Pin #${targetPin.id}`);
          renderSpotting(ui.view === 'spotting' ? document.getElementById('standaloneSpottingMount') : document.getElementById('tab-spotting'));
        }
        return;
      }

      if (target.id === 'resetLabelsBtn') {
        initPlateState(ui.plateIdx);
        renderSpotting(ui.view === 'spotting' ? document.getElementById('standaloneSpottingMount') : document.getElementById('tab-spotting'));
        return;
      }

      const pinIdAttr = target.getAttribute('data-pin-id');
      if (pinIdAttr !== null) {
        ui.activePinId = Number(pinIdAttr);
        if (ui.spotMode === 'study') {
          renderSpotting(ui.view === 'spotting' ? document.getElementById('standaloneSpottingMount') : document.getElementById('tab-spotting'));
        } else {
          // Highlight active pin without losing focus on input
          document.querySelectorAll('.pin-dot, .pin-row').forEach((el) => {
            el.classList.toggle('active', Number(el.getAttribute('data-pin-id')) === ui.activePinId);
          });
        }
        return;
      }

      // Mistakes removal
      const remId = target.getAttribute('data-remove-mistake');
      if (remId) {
        persisted.mistakes = persisted.mistakes.filter((id) => id !== remId);
        saveState();
        updateHeaderStats();
        renderMistakes();
        showToast('Marked mastered');
      }
    });

    // Live typing inside Blank-and-Fill inputs
    main.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-fill-input]');
      if (!inp) return;
      const pinId = Number(inp.getAttribute('data-fill-input'));
      ui.activePinId = pinId;
      ui.fillInputs[pinId] = inp.value;
      ui.fillChecked = false;
    });

    main.addEventListener('focusin', (e) => {
      const inp = e.target.closest('[data-fill-input]');
      if (!inp) return;
      ui.activePinId = Number(inp.getAttribute('data-fill-input'));
      document.querySelectorAll('.pin-dot, .pin-row').forEach((el) => {
        el.classList.toggle('active', Number(el.getAttribute('data-pin-id')) === ui.activePinId);
      });
    });
  }

  /* ---------- Init ---------- */
  async function init() {
    loadState();
    try {
      await loadData();
    } catch (err) {
      const chList = document.getElementById('chapterList');
      if (chList) {
        chList.innerHTML = `<div class="empty-box">Unable to load JSON files. Serve this folder via Cloudflare Pages or a local web server.</div>`;
      }
      return;
    }
    initPlateState(0);
    buildPracticeQueue('All');
    updateHeaderStats();
    bindEvents();
    renderHome();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
