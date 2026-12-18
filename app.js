/* =========================================================
   Decoupled Quiz Engine (Loads chapters.json & chapterX.json)
   ========================================================= */

(() => {
  const STORAGE_KEYS = {
    theme: "sm_quiz_theme",
    font: "sm_quiz_font",
    scores: "sm_quiz_best_scores",
    session: "sm_quiz_active_session"
  };

  const LETTERS = ["A", "B", "C", "D", "E", "F"];

  const state = {
    manifest: null,
    chapters: [],
    selectedChapterMeta: null,
    loadedChapterData: null,
    config: {
      mode: "study", // 'study' | 'exam'
      count: "all",
      shuffleOptions: true,
      shuffleQuestions: false
    },
    quiz: null, // { chapterId, chapterTitle, mode, questions, answers, flagged, currentIndex, elapsedSec }
    timerHandle: null,
    reviewFilter: "all"
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const views = {
    home: $("homeView"),
    setup: $("setupView"),
    quiz: $("quizView"),
    results: $("resultsView")
  };

  function showView(name) {
    Object.entries(views).forEach(([k, el]) => {
      el.classList.toggle("active", k === name);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function formatTime(totalSec) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Storage helpers
  function getBestScores() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.scores) || "{}");
    } catch {
      return {};
    }
  }

  function saveBestScore(chapterId, correct, total) {
    if (!chapterId || total <= 0) return;
    const pct = Math.round((correct / total) * 100);
    const scores = getBestScores();
    const prev = scores[chapterId];
    if (!prev || pct >= prev.percent) {
      scores[chapterId] = { correct, total, percent: pct, updatedAt: Date.now() };
      localStorage.setItem(STORAGE_KEYS.scores, JSON.stringify(scores));
    }
  }

  function saveSession() {
    if (!state.quiz) return;
    try {
      localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(state.quiz));
    } catch {
      // ignore storage quota issues
    }
  }

  function clearSession() {
    localStorage.removeItem(STORAGE_KEYS.session);
  }

  function loadSavedSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.session);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  // Theme & Font preferences
  function initPreferences() {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.theme) || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
    $("themeIcon").textContent = savedTheme === "dark" ? "☀️" : "🌙";

    const savedFont = localStorage.getItem(STORAGE_KEYS.font) || "md";
    document.documentElement.setAttribute("data-font", savedFont);
    document.querySelectorAll(".font-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.size === savedFont);
    });
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(STORAGE_KEYS.theme, next);
    $("themeIcon").textContent = next === "dark" ? "☀️" : "🌙";
  }

  function setFontSize(size) {
    document.documentElement.setAttribute("data-font", size);
    localStorage.setItem(STORAGE_KEYS.font, size);
    document.querySelectorAll(".font-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.size === size);
    });
  }

  // URL Sharing helpers
  function getChapterShareUrl(chapterId) {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    if (chapterId) {
      url.searchParams.set("chapter", chapterId);
    }
    return url.toString();
  }

  async function shareOrCopy(title, text, url) {
    if (navigator.share && window.location.protocol.startsWith("http")) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    const payload = url ? `${text}\n${url}` : text;
    try {
      await navigator.clipboard.writeText(payload);
      showToast("ക്ലിപ്പ്ബോർഡിലേക്ക് പകർത്തി!");
    } catch {
      prompt("താഴെ കാണുന്ന ലിങ്ക് കോപ്പി ചെയ്യുക:", payload);
    }
  }

  // Data Normalization (supports both our clean schema and Apps Script raw schema)
  function normalizeChapterData(raw, fallbackMeta = {}) {
    const rawQuestions = Array.isArray(raw) ? raw : raw.questions || [];
    const normalizedQuestions = rawQuestions
      .map((q, idx) => {
        const questionText = (q.question || q.question_text || "").trim();
        let options = [];
        let answer = "";

        if (Array.isArray(q.options)) {
          options = q.options.map((o) => String(o).trim()).filter(Boolean);
        } else if (q.options && typeof q.options === "object") {
          options = Object.values(q.options).map((o) => String(o).trim()).filter(Boolean);
        }

        if (typeof q.answer === "string" && q.answer.trim()) {
          answer = q.answer.trim();
        } else if (Array.isArray(q.correctAnswers) && q.correctAnswers.length > 0) {
          answer = String(q.correctAnswers[0]).trim();
        } else if (typeof q.correct_answer === "string" && q.options && q.options[q.correct_answer]) {
          answer = String(q.options[q.correct_answer]).trim();
        }

        if (!answer && options.length > 0) {
          answer = options[0];
        }

        return {
          id: q.id ?? q.number ?? idx + 1,
          question: questionText,
          options,
          answer,
          explanation: (q.explanation || "").trim()
        };
      })
      .filter((q) => q.question && q.options.length >= 2);

    return {
      id: raw.id || fallbackMeta.id || "custom-chapter",
      number: raw.number ?? fallbackMeta.number ?? "",
      title: raw.title || fallbackMeta.title || "ക്വിസ്",
      subtitle: raw.subtitle || fallbackMeta.subtitle || "",
      source: raw.source || "",
      questions: normalizedQuestions
    };
  }

  // Load Manifest
  async function loadManifest() {
    const grid = $("chaptersGrid");
    try {
      const resp = await fetch("data/chapters.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const chapters = Array.isArray(data) ? data : data.chapters || [];
      state.manifest = data;
      state.chapters = chapters;

      if (data.appTitle) {
        $("headerTitle").textContent = data.appTitle;
        $("heroTitle").textContent = data.appTitle;
        document.title = data.appTitle;
      }
      if (data.appSubtitle) {
        $("heroSubtitle").textContent = data.appSubtitle;
      }

      $("corsBanner").classList.add("hidden");
      renderChaptersList();
      checkUrlDeepLink();
    } catch (err) {
      console.warn("Could not fetch data/chapters.json:", err);
      $("corsBanner").classList.remove("hidden");
      grid.innerHTML = `
        <div class="loading-state">
          <p><strong>അധ്യായങ്ങൾ ഓട്ടോമാറ്റിക്കായി ലോഡ് ചെയ്യാനായില്ല.</strong></p>
          <p>മുകളിലുള്ള <strong>“📂 ലോക്കൽ JSON തുറക്കുക”</strong> ബട്ടൺ ക്ലിക്ക് ചെയ്ത് <code>data/chapter3.json</code> തിരഞ്ഞെടുക്കാം.</p>
        </div>
      `;
    }
  }

  function renderResumeBanner() {
    const saved = loadSavedSession();
    const banner = $("resumeBanner");
    if (!saved) {
      banner.classList.add("hidden");
      return;
    }
    const answeredCount = Object.keys(saved.answers || {}).length;
    $("resumeDetails").textContent = `${saved.chapterTitle} • ${answeredCount} / ${saved.questions.length} ചോദ്യങ്ങൾക്ക് ഉത്തരം നൽകി`;
    banner.classList.remove("hidden");
  }

  function renderChaptersList() {
    const grid = $("chaptersGrid");
    const scores = getBestScores();
    const totalQs = state.chapters.reduce((sum, c) => sum + (Number(c.questionCount) || 0), 0);
    $("chapterCountBadge").textContent = `${state.chapters.length} ക്വിസുകൾ • ${totalQs} ചോദ്യങ്ങൾ`;

    if (!state.chapters.length) {
      grid.innerHTML = `<div class="loading-state">ഇതുവരെ അധ്യായങ്ങൾ ചേർത്തിട്ടില്ല.</div>`;
      return;
    }

    grid.innerHTML = state.chapters
      .map((ch) => {
        const best = scores[ch.id];
        const bestBadge = best
          ? `<span class="best-score-badge">മികച്ച സ്കോർ: ${best.percent}% (${best.correct}/${best.total})</span>`
          : "";
        const tag = ch.number ? `അധ്യായം ${ch.number}` : "അധ്യായം";
        return `
          <article class="chapter-card">
            <div class="chapter-card-top">
              <span class="chapter-tag">${escapeHtml(tag)}</span>
              ${bestBadge}
            </div>
            <h3>${escapeHtml(ch.title)}</h3>
            <p class="chapter-desc">${escapeHtml(ch.description || ch.subtitle || "")}</p>
            <div class="chapter-meta">
              <span>📝 ${ch.questionCount || "?"} ചോദ്യങ്ങൾ</span>
              ${ch.subtitle ? `<span>• ${escapeHtml(ch.subtitle)}</span>` : ""}
            </div>
            <div class="chapter-actions">
              <button type="button" class="btn btn-primary btn-sm open-chapter-btn" data-id="${escapeHtml(ch.id)}">ക്വിസ് തുറക്കുക</button>
              <button type="button" class="btn btn-secondary btn-sm share-chapter-btn" data-id="${escapeHtml(ch.id)}" title="ലിങ്ക് പകർത്തുക">🔗</button>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll(".open-chapter-btn").forEach((btn) => {
      btn.addEventListener("click", () => openChapterById(btn.dataset.id));
    });
    grid.querySelectorAll(".share-chapter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ch = state.chapters.find((c) => c.id === btn.dataset.id);
        const url = getChapterShareUrl(ch.id);
        shareOrCopy(ch.title, `${ch.title} — ക്വിസ് ചെയ്തുനോക്കൂ:`, url);
      });
    });
  }

  function checkUrlDeepLink() {
    const params = new URLSearchParams(window.location.search);
    const chParam = params.get("chapter");
    if (!chParam) return;

    const match = state.chapters.find(
      (c) => c.id === chParam || String(c.number) === chParam
    );
    if (match) {
      openChapterById(match.id);
    }
  }

  async function openChapterById(chapterId) {
    const meta = state.chapters.find((c) => c.id === chapterId);
    if (!meta) return;

    try {
      const resp = await fetch(meta.file, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const raw = await resp.json();
      const chapterData = normalizeChapterData(raw, meta);
      openSetupScreen(chapterData, meta);
    } catch (err) {
      console.error(err);
      showToast("ചാപ്റ്റർ JSON ഫയൽ ലോഡ് ചെയ്യാനായില്ല.");
    }
  }

  function openSetupScreen(chapterData, meta = {}) {
    state.selectedChapterMeta = meta;
    state.loadedChapterData = chapterData;

    const total = chapterData.questions.length;
    $("setupChapterTag").textContent = chapterData.number
      ? `അധ്യായം ${chapterData.number}`
      : "ക്വിസ്";
    $("setupTitle").textContent = chapterData.title;
    $("setupSubtitle").textContent = chapterData.subtitle || chapterData.source || "";
    $("setupMeta").textContent = `ആകെ ${total} ബഹുവികൽപ്പ ചോദ്യങ്ങൾ • ഓരോ ചോദ്യത്തിനും വിശദീകരണം ഉൾപ്പെടുത്തിയിട്ടുണ്ട്`;

    // Update count chips dynamically
    const chips = $("countSelector").querySelectorAll(".chip");
    chips.forEach((chip) => {
      const val = chip.dataset.count;
      if (val === "all") {
        chip.textContent = `എല്ലാം (${total})`;
        chip.classList.remove("hidden");
      } else {
        const n = parseInt(val, 10);
        chip.classList.toggle("hidden", n >= total);
      }
    });

    // Reset active chip to 'all' if selected count exceeds total
    if (state.config.count !== "all" && parseInt(state.config.count, 10) >= total) {
      state.config.count = "all";
      chips.forEach((c) => c.classList.toggle("active", c.dataset.count === "all"));
    }

    // Update URL cleanly without reload when served over http(s)
    if (window.location.protocol.startsWith("http") && chapterData.id && chapterData.id !== "custom-chapter") {
      const url = new URL(window.location.href);
      url.searchParams.set("chapter", chapterData.id);
      window.history.replaceState({}, "", url);
    }

    showView("setup");
  }

  // Start Quiz
  function startQuiz(customQuestions = null) {
    const data = state.loadedChapterData;
    if (!data || !data.questions.length) return;

    let pool = customQuestions ? customQuestions.slice() : data.questions.slice();
    if (state.config.shuffleQuestions && !customQuestions) {
      pool = shuffleArray(pool);
    }
    if (!customQuestions && state.config.count !== "all") {
      const limit = parseInt(state.config.count, 10);
      pool = pool.slice(0, limit);
    }

    const prepared = pool.map((q) => ({
      id: q.id,
      question: q.question,
      options: state.config.shuffleOptions ? shuffleArray(q.options) : q.options.slice(),
      answer: q.answer,
      explanation: q.explanation
    }));

    state.quiz = {
      chapterId: data.id,
      chapterTitle: data.title,
      mode: state.config.mode,
      questions: prepared,
      answers: {}, // index -> selected option text
      flagged: [],
      currentIndex: 0,
      elapsedSec: 0
    };

    saveSession();
    enterQuizView();
  }

  function enterQuizView() {
    $("quizChapterLabel").textContent = state.quiz.chapterTitle;
    $("quizLiveScorePill").classList.toggle("hidden", state.quiz.mode !== "study");
    startTimer();
    renderCurrentQuestion();
    showView("quiz");
  }

  function startTimer() {
    stopTimer();
    $("quizTimerPill").textContent = `⏱ ${formatTime(state.quiz.elapsedSec)}`;
    state.timerHandle = setInterval(() => {
      if (!state.quiz) return;
      state.quiz.elapsedSec += 1;
      $("quizTimerPill").textContent = `⏱ ${formatTime(state.quiz.elapsedSec)}`;
      if (state.quiz.elapsedSec % 10 === 0) {
        saveSession();
      }
    }, 1000);
  }

  function stopTimer() {
    if (state.timerHandle) {
      clearInterval(state.timerHandle);
      state.timerHandle = null;
    }
  }

  function computeLiveCorrect() {
    if (!state.quiz) return 0;
    let c = 0;
    state.quiz.questions.forEach((q, idx) => {
      if (state.quiz.answers[idx] === q.answer) c += 1;
    });
    return c;
  }

  function renderCurrentQuestion() {
    const quiz = state.quiz;
    const idx = quiz.currentIndex;
    const q = quiz.questions[idx];
    const total = quiz.questions.length;
    const selected = quiz.answers[idx];
    const isStudy = quiz.mode === "study";
    const isAnswered = selected !== undefined;

    $("quizProgressPill").textContent = `${idx + 1} / ${total}`;
    $("quizProgressBar").style.width = `${((idx + 1) / total) * 100}%`;
    $("quizLiveScorePill").textContent = `✓ ${computeLiveCorrect()}`;
    $("questionNumberBadge").textContent = `ചോദ്യം ${idx + 1} (Q${q.id})`;

    const isFlagged = quiz.flagged.includes(idx);
    const flagBtn = $("flagQuestionBtn");
    flagBtn.classList.toggle("flagged", isFlagged);
    flagBtn.setAttribute("aria-pressed", String(isFlagged));
    $("flagIcon").textContent = isFlagged ? "★" : "☆";

    $("questionText").textContent = q.question;

    const optionsList = $("optionsList");
    optionsList.innerHTML = q.options
      .map((opt, optIdx) => {
        let cls = "option-btn";
        let disabledAttr = "";

        if (isStudy && isAnswered) {
          disabledAttr = "disabled";
          if (opt === q.answer) {
            cls += " correct";
          } else if (opt === selected) {
            cls += " wrong";
          }
        } else if (opt === selected) {
          cls += " selected";
        }

        return `
          <button type="button" class="${cls}" data-opt-index="${optIdx}" ${disabledAttr}>
            <span class="option-key">${LETTERS[optIdx] || optIdx + 1}</span>
            <span class="option-text">${escapeHtml(opt)}</span>
          </button>
        `;
      })
      .join("");

    optionsList.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const optIdx = parseInt(btn.dataset.optIndex, 10);
        selectOption(optIdx);
      });
    });

    // Explanation box (Study mode after answering)
    const expBox = $("explanationBox");
    if (isStudy && isAnswered) {
      const ok = selected === q.answer;
      expBox.classList.remove("hidden", "is-correct", "is-wrong");
      expBox.classList.add(ok ? "is-correct" : "is-wrong");
      const verdict = $("explanationVerdict");
      verdict.textContent = ok ? "✓ ശരിയുത്തരം" : "✕ തെറ്റായ ഉത്തരം";
      verdict.className = `verdict-pill ${ok ? "ok" : "bad"}`;
      $("explanationText").textContent =
        q.explanation || `ശരിയായ ഉത്തരം: ${q.answer}`;
    } else {
      expBox.classList.add("hidden");
    }

    // Navigation buttons
    $("prevBtn").disabled = idx === 0;
    const isLast = idx === total - 1;
    $("nextBtn").classList.toggle("hidden", isLast);
    $("finishBtn").classList.toggle("hidden", !isLast);
  }

  function selectOption(optIdx) {
    const quiz = state.quiz;
    const idx = quiz.currentIndex;
    const q = quiz.questions[idx];
    if (!q || optIdx < 0 || optIdx >= q.options.length) return;

    if (quiz.mode === "study" && quiz.answers[idx] !== undefined) {
      return; // locked once answered in study mode
    }

    quiz.answers[idx] = q.options[optIdx];
    saveSession();
    renderCurrentQuestion();
  }

  function toggleFlag() {
    const quiz = state.quiz;
    const idx = quiz.currentIndex;
    const pos = quiz.flagged.indexOf(idx);
    if (pos === -1) {
      quiz.flagged.push(idx);
    } else {
      quiz.flagged.splice(pos, 1);
    }
    saveSession();
    renderCurrentQuestion();
  }

  function goToQuestion(index) {
    if (!state.quiz) return;
    if (index < 0 || index >= state.quiz.questions.length) return;
    state.quiz.currentIndex = index;
    saveSession();
    renderCurrentQuestion();
  }

  // Question Palette Modal
  function openPalette() {
    const quiz = state.quiz;
    const grid = $("paletteGrid");
    grid.innerHTML = quiz.questions
      .map((q, idx) => {
        const classes = ["pal-item"];
        const ans = quiz.answers[idx];
        if (idx === quiz.currentIndex) classes.push("current");
        if (ans !== undefined) {
          if (quiz.mode === "study" && ans !== q.answer) {
            classes.push("wrong");
          } else {
            classes.push("answered");
          }
        }
        if (quiz.flagged.includes(idx)) classes.push("flagged");
        return `<button type="button" class="${classes.join(" ")}" data-q-idx="${idx}">${idx + 1}</button>`;
      })
      .join("");

    grid.querySelectorAll(".pal-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        goToQuestion(parseInt(btn.dataset.qIdx, 10));
        closePalette();
      });
    });

    $("paletteModal").classList.remove("hidden");
  }

  function closePalette() {
    $("paletteModal").classList.add("hidden");
  }

  // Finish & Results
  function finishQuiz() {
    const quiz = state.quiz;
    if (!quiz) return;

    const unanswered = quiz.questions.length - Object.keys(quiz.answers).length;
    if (unanswered > 0) {
      const ok = confirm(
        `${unanswered} ചോദ്യങ്ങൾക്ക് ഇതുവരെ ഉത്തരം നൽകിയിട്ടില്ല. എന്നിരുന്നാലും ക്വിസ് സമർപ്പിക്കണോ?`
      );
      if (!ok) return;
    }

    stopTimer();
    clearSession();

    let correct = 0;
    let wrong = 0;
    let skipped = 0;

    quiz.questions.forEach((q, idx) => {
      const ans = quiz.answers[idx];
      if (ans === undefined) skipped += 1;
      else if (ans === q.answer) correct += 1;
      else wrong += 1;
    });

    const total = quiz.questions.length;
    const percent = Math.round((correct / total) * 100);

    saveBestScore(quiz.chapterId, correct, total);

    $("resultModeBadge").textContent =
      quiz.mode === "study" ? "പഠന മോഡ് ഫലം" : "പരീക്ഷാ മോഡ് ഫലം";
    $("resultChapterTitle").textContent = quiz.chapterTitle;
    $("resultPercent").textContent = `${percent}%`;
    $("resultFraction").textContent = `${correct} / ${total}`;
    $("metricCorrect").textContent = correct;
    $("metricWrong").textContent = wrong;
    $("metricSkipped").textContent = skipped;
    $("metricTime").textContent = formatTime(quiz.elapsedSec);

    let heading = "നന്നായി പരിശ്രമിച്ചു!";
    if (percent >= 90) heading = "അഭിനന്ദനങ്ങൾ! മികച്ച പ്രകടനം!";
    else if (percent >= 70) heading = "വളരെ നല്ല സ്കോർ!";
    else if (percent >= 50) heading = "കൊള്ളാം! ഇനിയും മെച്ചപ്പെടുത്താം.";
    $("resultHeading").textContent = heading;

    const deg = Math.round((percent / 100) * 360);
    const ringColor = percent >= 70 ? "var(--success)" : percent >= 45 ? "var(--primary)" : "var(--danger)";
    $("scoreRing").style.background = `conic-gradient(${ringColor} ${deg}deg, var(--surface-alt) ${deg}deg)`;

    $("retryWrongBtn").classList.toggle("hidden", wrong + skipped === 0);

    state.reviewFilter = "all";
    $("reviewFilterRow").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.filter === "all");
    });

    renderReviewList();
    renderChaptersList();
    renderResumeBanner();
    showView("results");
  }

  function renderReviewList() {
    const quiz = state.quiz;
    const filter = state.reviewFilter;
    const container = $("reviewList");

    const items = quiz.questions
      .map((q, idx) => {
        const userAns = quiz.answers[idx];
        const status =
          userAns === undefined
            ? "skipped"
            : userAns === q.answer
            ? "correct"
            : "wrong";
        const isFlagged = quiz.flagged.includes(idx);
        return { q, idx, userAns, status, isFlagged };
      })
      .filter((item) => {
        if (filter === "wrong") return item.status === "wrong" || item.status === "skipped";
        if (filter === "correct") return item.status === "correct";
        if (filter === "flagged") return item.isFlagged;
        return true;
      });

    if (!items.length) {
      container.innerHTML = `<div class="loading-state">ഈ വിഭാഗത്തിൽ ചോദ്യങ്ങളൊന്നുമില്ല.</div>`;
      return;
    }

    container.innerHTML = items
      .map(({ q, idx, userAns, status, isFlagged }) => {
        const statusLabel =
          status === "correct"
            ? `<span class="verdict-pill ok">✓ ശരി</span>`
            : status === "wrong"
            ? `<span class="verdict-pill bad">✕ തെറ്റ്</span>`
            : `<span class="verdict-pill">− വിട്ടുകളഞ്ഞു</span>`;

        const userRow =
          status === "wrong"
            ? `<div class="review-ans-row review-ans-user-wrong"><strong>നിങ്ങളുടെ ഉത്തരം:</strong> ${escapeHtml(userAns)}</div>`
            : status === "skipped"
            ? `<div class="review-ans-row review-ans-skipped">ഉത്തരം നൽകിയില്ല</div>`
            : "";

        return `
          <article class="review-item status-${status}">
            <div class="review-top">
              <span class="q-badge">ചോദ്യം ${idx + 1} (Q${q.id}) ${isFlagged ? "★" : ""}</span>
              ${statusLabel}
            </div>
            <p class="review-q">${escapeHtml(q.question)}</p>
            ${userRow}
            <div class="review-ans-row review-ans-correct"><strong>ശരിയുത്തരം:</strong> ${escapeHtml(q.answer)}</div>
            ${q.explanation ? `<p class="review-exp"><strong>വിശദീകരണം:</strong> ${escapeHtml(q.explanation)}</p>` : ""}
          </article>
        `;
      })
      .join("");
  }

  function buildShareScoreText() {
    const quiz = state.quiz;
    const total = quiz.questions.length;
    const correct = computeLiveCorrect();
    const pct = Math.round((correct / total) * 100);
    const url = window.location.protocol.startsWith("http")
      ? getChapterShareUrl(quiz.chapterId !== "custom-chapter" ? quiz.chapterId : "")
      : "";
    return {
      text: `📘 ${quiz.chapterTitle}\n🏆 എന്റെ സ്കോർ: ${correct}/${total} (${pct}%)\n⏱ സമയം: ${formatTime(quiz.elapsedSec)}\n\nനിങ്ങളും ഈ ക്വിസ് ചെയ്തുനോക്കൂ!`,
      url
    };
  }

  // Local JSON file loader
  function handleLocalFileUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const normalized = normalizeChapterData(parsed, {
          id: "custom-" + file.name.replace(/\.json$/i, ""),
          title: file.name.replace(/\.json$/i, "")
        });
        if (!normalized.questions.length) {
          showToast("ഈ JSON ഫയലിൽ സാധുവായ ചോദ്യങ്ങളൊന്നും കണ്ടെത്തിയില്ല.");
          return;
        }
        openSetupScreen(normalized, {});
        showToast(`${normalized.questions.length} ചോദ്യങ്ങൾ ലോഡ് ചെയ്തു!`);
      } catch (err) {
        console.error(err);
        showToast("JSON ഫയൽ വായിക്കാൻ സാധിച്ചില്ല. ഫോർമാറ്റ് പരിശോധിക്കുക.");
      } finally {
        event.target.value = "";
      }
    };
    reader.readAsText(file, "utf-8");
  }

  // Event Bindings
  function bindEvents() {
    $("themeToggleBtn").addEventListener("click", toggleTheme);

    document.querySelectorAll(".font-btn").forEach((btn) => {
      btn.addEventListener("click", () => setFontSize(btn.dataset.size));
    });

    $("homeBrandBtn").addEventListener("click", () => {
      if (views.quiz.classList.contains("active")) {
        stopTimer();
        saveSession();
      }
      renderResumeBanner();
      showView("home");
    });

    $("localJsonInput").addEventListener("change", handleLocalFileUpload);

    $("shareAppBtn").addEventListener("click", () => {
      shareOrCopy(
        document.title,
        "സീറോമലബാർ സമുദായ ശക്തീകരണവർഷം - 2026 ഇന്ററാക്ടീവ് ക്വിസ്:",
        getChapterShareUrl("")
      );
    });

    $("resumeQuizBtn").addEventListener("click", () => {
      const saved = loadSavedSession();
      if (!saved) return;
      state.quiz = saved;
      enterQuizView();
    });

    $("discardResumeBtn").addEventListener("click", () => {
      clearSession();
      renderResumeBanner();
      showToast("പഴയ സെഷൻ നീക്കം ചെയ്തു.");
    });

    $("setupBackBtn").addEventListener("click", () => {
      if (window.location.protocol.startsWith("http")) {
        const url = new URL(window.location.href);
        url.searchParams.delete("chapter");
        window.history.replaceState({}, "", url);
      }
      renderResumeBanner();
      showView("home");
    });

    $("setupShareBtn").addEventListener("click", () => {
      const data = state.loadedChapterData;
      if (!data) return;
      shareOrCopy(
        data.title,
        `${data.title} (${data.questions.length} ചോദ്യങ്ങൾ) — ക്വിസ് ചെയ്തുനോക്കൂ:`,
        getChapterShareUrl(data.id !== "custom-chapter" ? data.id : "")
      );
    });

    $("modeSelector").querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.config.mode = btn.dataset.mode;
        $("modeSelector")
          .querySelectorAll(".seg-btn")
          .forEach((b) => b.classList.toggle("active", b === btn));
      });
    });

    $("countSelector").querySelectorAll(".chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.config.count = chip.dataset.count;
        $("countSelector")
          .querySelectorAll(".chip")
          .forEach((c) => c.classList.toggle("active", c === chip));
      });
    });

    $("shuffleOptionsToggle").addEventListener("change", (e) => {
      state.config.shuffleOptions = e.target.checked;
    });

    $("shuffleQuestionsToggle").addEventListener("change", (e) => {
      state.config.shuffleQuestions = e.target.checked;
    });

    $("startQuizBtn").addEventListener("click", () => startQuiz());

    $("quitQuizBtn").addEventListener("click", () => {
      stopTimer();
      saveSession();
      renderResumeBanner();
      showView("home");
    });

    $("flagQuestionBtn").addEventListener("click", toggleFlag);
    $("prevBtn").addEventListener("click", () => goToQuestion(state.quiz.currentIndex - 1));
    $("nextBtn").addEventListener("click", () => goToQuestion(state.quiz.currentIndex + 1));
    $("finishBtn").addEventListener("click", finishQuiz);

    $("openPaletteBtn").addEventListener("click", openPalette);
    $("closePaletteBtn").addEventListener("click", closePalette);
    $("paletteBackdrop").addEventListener("click", closePalette);
    $("paletteFinishBtn").addEventListener("click", () => {
      closePalette();
      finishQuiz();
    });

    // Results actions
    $("shareScoreBtn").addEventListener("click", () => {
      const { text, url } = buildShareScoreText();
      shareOrCopy(state.quiz.chapterTitle, text, url);
    });

    $("whatsappShareBtn").addEventListener("click", () => {
      const { text, url } = buildShareScoreText();
      const full = url ? `${text}\n${url}` : text;
      window.open(`https://wa.me/?text=${encodeURIComponent(full)}`, "_blank", "noopener");
    });

    $("retryWrongBtn").addEventListener("click", () => {
      const wrongQs = state.quiz.questions.filter(
        (q, idx) => state.quiz.answers[idx] !== q.answer
      );
      if (!wrongQs.length) return;
      startQuiz(wrongQs);
    });

    $("retakeQuizBtn").addEventListener("click", () => {
      if (state.loadedChapterData) {
        openSetupScreen(state.loadedChapterData, state.selectedChapterMeta || {});
      } else {
        startQuiz(state.quiz.questions);
      }
    });

    $("resultsHomeBtn").addEventListener("click", () => {
      renderResumeBanner();
      showView("home");
    });

    $("reviewFilterRow").querySelectorAll(".chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.reviewFilter = chip.dataset.filter;
        $("reviewFilterRow")
          .querySelectorAll(".chip")
          .forEach((c) => c.classList.toggle("active", c === chip));
        renderReviewList();
      });
    });

    // Keyboard shortcuts while taking quiz
    document.addEventListener("keydown", (e) => {
      if (!views.quiz.classList.contains("active")) return;
      if (!$("paletteModal").classList.contains("hidden")) {
        if (e.key === "Escape") closePalette();
        return;
      }

      const key = e.key.toLowerCase();
      if (["1", "2", "3", "4"].includes(key)) {
        selectOption(parseInt(key, 10) - 1);
      } else if (["a", "b", "c", "d"].includes(key)) {
        selectOption(key.charCodeAt(0) - 97);
      } else if (e.key === "ArrowRight") {
        if (state.quiz.currentIndex < state.quiz.questions.length - 1) {
          goToQuestion(state.quiz.currentIndex + 1);
        }
      } else if (e.key === "ArrowLeft") {
        if (state.quiz.currentIndex > 0) {
          goToQuestion(state.quiz.currentIndex - 1);
        }
      } else if (e.key === "Enter") {
        if (state.quiz.currentIndex < state.quiz.questions.length - 1) {
          goToQuestion(state.quiz.currentIndex + 1);
        }
      }
    });
  }

  // Boot
  initPreferences();
  bindEvents();
  renderResumeBanner();
  loadManifest();
})();
