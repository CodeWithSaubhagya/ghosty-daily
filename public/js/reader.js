'use strict';

function createReader() {
  const dialog = byId('reader');
  const scroller = dialog.querySelector('.reader-scroll');
  const content = byId('reader-content');
  const chapterList = byId('chapter-list');
  const picker = byId('chapter-picker');
  const listen = byId('reader-listen');
  const listenLabel = byId('reader-listen-label');
  const playIcon = byId('reader-play-icon');
  const pauseIcon = byId('reader-pause-icon');
  const meter = byId('reader-meter');
  const settings = dialog.querySelector('.reader-settings');
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const synth = canSpeak ? window.speechSynthesis : null;
  const settingsKey = 'ghosty.reader.v1';
  const positionsKey = 'ghosty.positions.v1';
  const preferences = readData(settingsKey);
  const positions = readData(positionsKey);
  let book;
  let trigger;
  let chapters = [];
  let current = 0;
  let speech;
  let spokenChapter;
  let paragraphIndex = 0;
  let saveTimer;
  let frame;

  function readData(key) {
    try { return JSON.parse(localStorage.getItem(key)) ?? {}; }
    catch { return {}; }
  }

  function writeData(key, data) {
    try { localStorage.setItem(key, JSON.stringify(data)); }
    catch { /* The current session retains its settings and reading position. */ }
  }

  function savePosition() {
    if (!book || !chapters.length) return;
    const paragraph = speech && spokenChapter !== current ? 0 : paragraphIndex;
    positions[book.id] = { chapter: current, paragraph, scroll: scroller.scrollTop };
    writeData(positionsKey, positions);
  }

  const controls = [
    ['reader-size', 'size'], ['reader-theme', 'theme'], ['reader-rate', 'rate'],
  ];
  for (const [id, key] of controls) {
    const control = byId(id);
    if ([...control.options].some((option) => option.value === preferences[key])) control.value = preferences[key];
    dialog.dataset[key] = control.value;
    control.addEventListener('change', () => {
      preferences[key] = control.value;
      dialog.dataset[key] = control.value;
      writeData(settingsKey, preferences);
      if (key === 'rate' && speech) speakNext(spokenChapter, paragraphIndex);
      if (dialog.open) updateProgress();
    });
  }

  function safeArticleURL(value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && url.hostname === 'en.wikipedia.org') return url.href;
    } catch { /* Use the book search fallback for older bookmarks. */ }
    return `https://openlibrary.org/search?${new URLSearchParams({ q: `${book.title} ${book.author}` })}`;
  }

  function open(nextBook, nextTrigger) {
    book = nextBook;
    trigger = nextTrigger;
    chapters = Array.isArray(book.chapters) ? book.chapters : [];
    current = 0;
    paragraphIndex = 0;
    byId('reader-top-title').textContent = book.title;
    const source = book.source;
    const license = 'https://creativecommons.org/licenses/by-sa/4.0/';
    const restoredScroll = positions[book.id]?.scroll;
    const sections = chapters.map(({ title, paragraphs }, index) => `<section class="reading-chapter" id="reading-chapter-${index}">
      <p class="chapter-number">Chapter ${index + 1} of ${chapters.length}</p>
      <h3>${escapeHTML(title)}</h3>
      ${paragraphs.map((paragraph) => `<p>${escapeHTML(paragraph)}</p>`).join('')}
    </section>`).join('');

    content.innerHTML = `<header class="reading-title">
      <p class="reading-meta">${escapeHTML(bookMeta(book))}</p>
      <h2 id="reader-title">${escapeHTML(book.title)}</h2>
      <p class="reading-author">${escapeHTML(book.author)}</p>
      ${saveMarkup(book)}
    </header>
    ${sections}
    <footer class="reading-end">
      ${source ? `<p>Selected sections from <a href="${escapeHTML(safeArticleURL(source.url))}" target="_blank" rel="noopener">${escapeHTML(source.title)} on Wikipedia</a>,
        by Wikipedia contributors, under <a href="${license}" target="_blank" rel="noopener">CC BY-SA 4.0</a>.</p>`
        : `<p>This bookmark opens the book’s catalog listing. <a href="${escapeHTML(safeArticleURL(null))}" target="_blank" rel="noopener">Find it on Open Library</a>.</p>`}
      ${chapters.length ? '<button id="reader-completion" class="primary-action" type="button"></button>' : ''}
    </footer>`;

    const labels = chapters.map(({ title }, index) => ({ title: escapeHTML(title), index }));
    chapterList.innerHTML = labels.map(({ title, index }) => (
      `<li><button type="button" data-chapter="${index}">${title}</button></li>`
    )).join('');
    picker.innerHTML = labels.map(({ title, index }) => `<option value="${index}">${index + 1}. ${title}</option>`).join('');
    byId('reader-outline').hidden = !chapters.length;
    dialog.querySelector('.reader-dock').hidden = !chapters.length;
    listen.disabled = !canSpeak;
    listen.title = canSpeak ? '' : 'Audio is unavailable in this browser.';
    byId('reader-rate').disabled = !canSpeak;
    dialog.showModal();
    scroller.scrollTop = Number.isFinite(restoredScroll) ? restoredScroll : 0;
    updateCompletion();
    updateProgress();
    paragraphIndex = positions[book.id]?.chapter === current
      ? Math.min(chapters[current]?.paragraphs.length - 1 || 0, Number(positions[book.id].paragraph) || 0)
      : 0;
    byId('close-reader').focus();
  }

  function updateCompletion() {
    const button = byId('reader-completion');
    if (button && book) button.textContent = state.read.has(book.id) ? 'Mark as unread' : 'Mark as finished';
  }

  function updateProgress() {
    if (!chapters.length) return;
    const threshold = scroller.getBoundingClientRect().top + 56;
    const sections = [...content.querySelectorAll('.reading-chapter')];
    const next = sections.findLastIndex((section) => section.getBoundingClientRect().top <= threshold);
    const remaining = scroller.scrollHeight - scroller.clientHeight;
    const percent = remaining > 0 ? Math.round(Math.min(100, scroller.scrollTop / remaining * 100)) : 100;
    setCurrent(remaining > 0 && remaining - scroller.scrollTop < 2 ? chapters.length - 1 : Math.max(0, next));
    meter.value = percent;
    byId('reader-percent').textContent = `${percent}%`;
  }

  function setCurrent(index) {
    if (index !== current && !speech) paragraphIndex = 0;
    current = index;
    picker.value = current;
    byId('chapter-previous').disabled = current === 0;
    byId('chapter-next').disabled = current === chapters.length - 1;
    for (const button of chapterList.querySelectorAll('[data-chapter]')) {
      if (Number(button.dataset.chapter) === current) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    }
  }

  function jumpTo(index, moveFocus = false) {
    const section = byId(`reading-chapter-${index}`);
    if (!section) return;
    scroller.scrollTop += section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 20;
    setCurrent(index);
    if (moveFocus) {
      const heading = section.querySelector('h3');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  function stopSpeaking() {
    const wasSpeaking = Boolean(speech);
    speech = undefined;
    if (wasSpeaking) synth.cancel();
    setPlaybackLabel('Listen');
  }

  function setPlaybackLabel(label) {
    const playing = label === 'Pause';
    listenLabel.textContent = label;
    playIcon.toggleAttribute('hidden', playing);
    pauseIcon.toggleAttribute('hidden', !playing);
  }

  function speakNext(chapterIndex, paragraph) {
    const text = chapters[chapterIndex]?.paragraphs[paragraph];
    if (!synth || !text) return;
    stopSpeaking();
    paragraphIndex = paragraph;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en';
    utterance.rate = Number(byId('reader-rate').value);
    speech = utterance;
    spokenChapter = chapterIndex;
    setPlaybackLabel('Pause');
    utterance.onend = () => {
      if (utterance !== speech) return;
      if (paragraph + 1 < chapters[chapterIndex].paragraphs.length) {
        speakNext(chapterIndex, paragraph + 1);
      } else if (chapterIndex + 1 < chapters.length) {
        jumpTo(chapterIndex + 1);
        speakNext(chapterIndex + 1, 0);
      } else {
        stopSpeaking();
      }
      savePosition();
    };
    utterance.onerror = () => {
      if (utterance !== speech) return;
      stopSpeaking();
      announce('Your browser could not play the narration. You can continue reading.');
    };
    synth.speak(utterance);
  }

  listen.addEventListener('click', () => {
    if (!canSpeak) return;
    if (!speech) {
      speakNext(current, paragraphIndex);
    } else if (synth.paused) {
      synth.resume();
      setPlaybackLabel('Pause');
    } else {
      synth.pause();
      setPlaybackLabel('Resume');
    }
  });

  function navigateChapter(index, focus) {
    if (!chapters[index]) return;
    const speaking = speech && !synth.paused;
    stopSpeaking();
    paragraphIndex = 0;
    jumpTo(index, focus);
    if (speaking) speakNext(index, 0);
    savePosition();
  }

  chapterList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-chapter]');
    if (button) navigateChapter(Number(button.dataset.chapter), true);
  });
  picker.addEventListener('change', () => navigateChapter(Number(picker.value), false));
  byId('chapter-previous').addEventListener('click', () => navigateChapter(current - 1, false));
  byId('chapter-next').addEventListener('click', () => navigateChapter(current + 1, false));

  scroller.addEventListener('scroll', () => {
    if (!dialog.open) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(updateProgress);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(savePosition, 200);
  });

  content.addEventListener('click', (event) => {
    if (event.target.id !== 'reader-completion') return;
    if (!state.read.delete(book.id)) state.read.add(book.id);
    saveState();
    renderProgress();
    updateCompletion();
  });

  function closeReader() {
    clearTimeout(saveTimer);
    cancelAnimationFrame(frame);
    updateProgress();
    savePosition();
    stopSpeaking();
    settings.open = false;
    dialog.close();
    (trigger?.isConnected ? trigger : document.querySelector('[data-page][aria-current]'))?.focus();
  }

  byId('close-reader').addEventListener('click', closeReader);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeReader();
  });

  return { open, updateCompletion, get book() { return book; } };
}
