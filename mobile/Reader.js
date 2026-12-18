import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import { ActionButton, colors, IconButton, ui } from './ui';

const sizes = { standard: 19, large: 22, largest: 25 };
const rates = [0.8, 1, 1.25, 1.5];

function wordsForSpeech(chapter) {
  return chapter.paragraphs.flatMap((paragraph) => {
    const pieces = [];
    let piece = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      if (piece.length + word.length > 900 && piece) {
        pieces.push(piece);
        piece = word;
      } else {
        piece = piece ? `${piece} ${word}` : word;
      }
    }
    if (piece) pieces.push(piece);
    return pieces;
  });
}

export default function Reader({ book, library, update, onClose, onSave }) {
  const savedPosition = library.positions[book.id];
  const initialChapter = Math.max(0, Math.min(savedPosition?.chapter ?? 0, book.chapters.length - 1));
  const [chapterIndex, setChapterIndex] = useState(initialChapter);
  const [ratio, setRatio] = useState(savedPosition?.ratio ?? 0);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState('');
  const [panel, setPanel] = useState(null);
  const scroll = useRef(null);
  const pendingRestore = useRef(savedPosition?.offset ?? 0);
  const position = useRef({ chapter: initialChapter, offset: pendingRestore.current, ratio: savedPosition?.ratio ?? 0 });
  const playback = useRef({ generation: 0, chapter: initialChapter, chunk: 0, playing: false });
  const saveTimer = useRef(null);

  const chapter = book.chapters[chapterIndex];
  const finished = Boolean(library.read[book.id]);
  const atEnd = chapterIndex === book.chapters.length - 1;
  const fontSize = sizes[library.size] ?? sizes.standard;
  const percent = finished ? 100 : Math.floor((chapterIndex + ratio) / book.chapters.length * 100);

  function savePosition() {
    const next = { ...position.current };
    update((previous) => ({ ...previous, positions: { ...previous.positions, [book.id]: next } }));
  }

  function stopPlayback() {
    playback.current.generation++;
    playback.current.playing = false;
    setPlaying(false);
    Speech.stop().catch(() => {});
  }

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        clearTimeout(saveTimer.current);
        savePosition();
        stopPlayback();
      }
    });
    return () => {
      subscription.remove();
      clearTimeout(saveTimer.current);
      savePosition();
      playback.current.generation++;
      Speech.stop().catch(() => {});
    };
  }, []);

  function changeChapter(index) {
    position.current = { chapter: index, offset: 0, ratio: 0 };
    pendingRestore.current = 0;
    setChapterIndex(index);
    setRatio(0);
    scroll.current?.scrollTo({ y: 0, animated: false });
    savePosition();
  }

  async function play(index, chunk = 0, rate = library.rate) {
    const generation = ++playback.current.generation;
    setMessage('');
    playback.current = { generation, chapter: index, chunk, playing: true };
    setPlaying(true);
    try {
      await Speech.stop();
    } catch {
      if (playback.current.generation === generation) {
        stopPlayback();
        setMessage('Could not start read-aloud on this phone.');
      }
      return;
    }
    if (playback.current.generation !== generation) return;
    const parts = wordsForSpeech(book.chapters[index]);

    function speakPart(part) {
      if (playback.current.generation !== generation) return;
      if (part >= parts.length) {
        if (index + 1 < book.chapters.length) {
          changeChapter(index + 1);
          play(index + 1, 0, rate);
        } else {
          stopPlayback();
          playback.current.chunk = 0;
        }
        return;
      }

      playback.current.chunk = part;
      Speech.speak(parts[part], {
        language: 'en', rate,
        onDone: () => speakPart(part + 1),
        onError: () => {
          if (playback.current.generation !== generation) return;
          stopPlayback();
          setMessage('Read-aloud needs an English text-to-speech voice on this phone.');
        },
      });
    }
    speakPart(chunk);
  }

  function jump(index) {
    if (!book.chapters[index] || index === chapterIndex) return;
    const wasPlaying = playback.current.playing;
    stopPlayback();
    playback.current.chapter = index;
    playback.current.chunk = 0;
    changeChapter(index);
    if (wasPlaying) play(index);
  }

  function togglePlayback() {
    if (playback.current.playing) stopPlayback();
    else play(chapterIndex, playback.current.chapter === chapterIndex ? playback.current.chunk : 0);
  }

  function trackScroll({ nativeEvent }) {
    if (pendingRestore.current > 0) return;
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    const y = Math.max(contentOffset.y, 0);
    const remaining = contentSize.height - layoutMeasurement.height;
    const fraction = remaining > 0 ? Math.min(y / remaining, 1) : 0;
    position.current = { chapter: chapterIndex, offset: y, ratio: fraction };
    setRatio(fraction);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(savePosition, 300);
  }

  function toggleRead() {
    update((previous) => ({ ...previous, read: { ...previous.read, [book.id]: !finished } }));
  }

  function openSource(href) {
    Linking.openURL(href).catch(() => setMessage('Could not open the source link.'));
  }

  return (
    <SafeAreaView style={ui.screen}>
      <View style={styles.top}>
        <IconButton icon="back" label="Back to books" onPress={onClose} />
        <Text numberOfLines={1} style={styles.topTitle}>{book.title}</Text>
        <IconButton icon="bookmark" label={library.saved[book.id] ? 'Remove bookmark' : 'Bookmark book'}
          active={Boolean(library.saved[book.id])} onPress={onSave} />
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.article}
        onScroll={trackScroll}
        scrollEventThrottle={64}
        onContentSizeChange={() => {
          if (pendingRestore.current > 0) {
            scroll.current?.scrollTo({ y: pendingRestore.current, animated: false });
            pendingRestore.current = 0;
          }
        }}
      >
        <Text style={styles.eyebrow}>Chapter {chapterIndex + 1} of {book.chapters.length}</Text>
        <Text accessibilityRole="header" style={styles.chapterTitle}>{chapter.title}</Text>
        {chapter.paragraphs.map((paragraph, index) => (
          <Text key={index} style={[styles.paragraph, { fontSize, lineHeight: fontSize * 1.58 }]}>{paragraph}</Text>
        ))}
        {atEnd && <View style={styles.end}>
          <Text style={styles.muted}>Selected sections by Wikipedia contributors.</Text>
          <Pressable accessibilityRole="link" onPress={() => openSource(book.source.url)}>
            <Text style={styles.link}>Open the source article</Text>
          </Pressable>
          <Pressable accessibilityRole="link" onPress={() => openSource('https://creativecommons.org/licenses/by-sa/4.0/')}>
            <Text style={styles.link}>CC BY-SA 4.0</Text>
          </Pressable>
          <ActionButton label={finished ? 'Mark as unread' : 'Mark as finished'} secondary onPress={toggleRead} />
        </View>}
      </ScrollView>
      <View style={styles.dock}>
        <View style={styles.dockTop}>
          <Pressable accessibilityRole="button" onPress={() => setPanel('chapters')} style={styles.smallAction}>
            <Text style={styles.dockLabel}>Chapters</Text>
          </Pressable>
          <View style={styles.progress} accessible accessibilityRole="progressbar" accessibilityLabel="Reading progress"
            accessibilityValue={{ min: 0, max: 100, now: percent }}>
            <View style={styles.track}><View style={[styles.fill, { width: `${percent}%` }]} /></View>
            <Text style={styles.dockLabel}>{percent}%</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => setPanel('settings')} style={styles.smallAction}>
            <Text style={styles.dockLabel}>Settings</Text>
          </Pressable>
        </View>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{message}</Text> : null}
        <View style={styles.controls}>
          <IconButton icon="previous" label="Previous chapter" disabled={chapterIndex === 0} onPress={() => jump(chapterIndex - 1)} />
          <ActionButton label={playing ? 'Pause' : 'Listen'} icon={playing ? 'pause' : 'play'} onPress={togglePlayback} style={styles.listen} />
          <IconButton icon="next" label="Next chapter" disabled={atEnd} onPress={() => jump(chapterIndex + 1)} />
        </View>
      </View>

      <Modal visible={Boolean(panel)} transparent animationType="fade" onRequestClose={() => setPanel(null)}>
        <View style={styles.scrim}>
          <SafeAreaView edges={['bottom']} style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={styles.sheetTitle}>{panel === 'chapters' ? 'Chapters' : 'Reader settings'}</Text>
              <ActionButton label="Done" secondary onPress={() => setPanel(null)} />
            </View>
            {panel === 'chapters' && <ScrollView>
              {book.chapters.map(({ title }, index) => (
                <Pressable key={index} accessibilityRole="button" accessibilityState={{ selected: chapterIndex === index }}
                  style={[styles.chapterOption, chapterIndex === index && styles.chosen]}
                  onPress={() => { jump(index); setPanel(null); }}>
                  <Text style={styles.chapterOptionLabel}>{index + 1}. {title}</Text>
                </Pressable>
              ))}
            </ScrollView>}
            {panel === 'settings' && <View style={styles.settings}>
              <Text style={styles.dockLabel}>Text size</Text>
              <View style={styles.options}>
                {Object.keys(sizes).map((size) => (
                  <Option key={size} label={{ standard: 'Standard', large: 'Large', largest: 'Extra large' }[size]}
                    selected={library.size === size} onPress={() => update((previous) => ({ ...previous, size }))} />
                ))}
              </View>
              <Text style={styles.dockLabel}>Playback speed</Text>
              <View style={styles.options}>
                {rates.map((rate) => (
                  <Option key={rate} label={`${rate}×`} selected={library.rate === rate} onPress={() => {
                    update((previous) => ({ ...previous, rate }));
                    if (playback.current.playing) play(playback.current.chapter, playback.current.chunk, rate);
                  }} />
                ))}
              </View>
            </View>}
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Option({ label, selected, onPress }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress}
      style={[styles.option, selected && styles.chosen]}>
      <Text style={styles.chapterOptionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 63,
    borderBottomColor: colors.line, borderBottomWidth: 1 },
  topTitle: { color: colors.text, fontWeight: '700', fontSize: 15, flex: 1, textAlign: 'center' },
  article: { gap: 17, padding: 23, paddingBottom: 37, alignSelf: 'center', maxWidth: 690, width: '100%' },
  eyebrow: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  chapterTitle: { color: colors.text, fontFamily: 'serif', fontSize: 36, lineHeight: 42, letterSpacing: -1 },
  paragraph: { color: colors.text, fontFamily: 'serif' },
  end: { gap: 13, borderTopColor: colors.line, borderTopWidth: 1, paddingTop: 15, alignItems: 'flex-start' },
  muted: { color: colors.muted, lineHeight: 20 },
  link: { color: colors.accent, textDecorationLine: 'underline', paddingVertical: 5 },
  dock: { paddingHorizontal: 15, paddingBottom: 8, paddingTop: 7, gap: 4, backgroundColor: colors.surface,
    borderTopWidth: 1, borderTopColor: colors.line },
  dockTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  smallAction: { borderRadius: 17, minHeight: 40, justifyContent: 'center', paddingHorizontal: 5 },
  dockLabel: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  progress: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', maxWidth: 250 },
  track: { flex: 1, height: 5, backgroundColor: colors.line, borderRadius: 9, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.accent },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11 },
  listen: { minWidth: 116 },
  scrim: { flex: 1, backgroundColor: '#0009', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, maxHeight: '76%', paddingHorizontal: 17, paddingTop: 14, borderTopLeftRadius: 23, borderTopRightRadius: 23 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingBottom: 10 },
  sheetTitle: { color: colors.text, fontFamily: 'serif', fontSize: 26, flexShrink: 1 },
  chapterOption: { padding: 12, borderRadius: 10 },
  chosen: { backgroundColor: colors.feature },
  chapterOptionLabel: { color: colors.text, fontSize: 14, lineHeight: 20 },
  settings: { gap: 10, paddingBottom: 14 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  option: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 19, paddingHorizontal: 12 },
});
