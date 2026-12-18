import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import Reader from './Reader';
import { ActionButton, bookMeta, colors, Cover, Icon, IconButton, ui } from './ui';

const EDITION_URL = 'https://codewithsaubhagya.github.io/ghosty-daily/api/today.json';
const EDITION_KEY = 'ghosty.edition.v1';
const LIBRARY_KEY = 'ghosty.library.v1';
const EMPTY_LIBRARY = { saved: {}, read: {}, positions: {}, size: 'standard', rate: 1 };
const RETRY_DELAY = 60_000;
const dateFormat = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata',
});

function isCurrent(edition) {
  return Array.isArray(edition?.books) && edition.books.length === 5
    && Number.isFinite(Date.parse(edition.nextRefreshAt))
    && Date.parse(edition.nextRefreshAt) > Date.now();
}

function useEdition() {
  const [edition, setEdition] = useState(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const current = useRef(null);
  const request = useRef(null);
  const timer = useRef(null);
  const mounted = useRef(false);

  const refresh = useCallback(async function refreshFeed() {
    if (!mounted.current || request.current) return;
    clearTimeout(timer.current);
    if (!isCurrent(current.current)) {
      current.current = null;
      setEdition(null);
    }
    const controller = new AbortController();
    request.current = controller;
    const deadline = setTimeout(() => controller.abort(), 12_000);
    setLoading(true);
    let delay = RETRY_DELAY;
    try {
      const response = await fetch(`${EDITION_URL}?t=${Math.floor(Date.now() / RETRY_DELAY)}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('The daily feed is unavailable');
      const next = await response.json();
      if (!mounted.current) return;
      if (isCurrent(next)) {
        current.current = next;
        setEdition(next);
        setStatus('');
        delay = Date.parse(next.nextRefreshAt) - Date.now() + 100;
        AsyncStorage.setItem(EDITION_KEY, JSON.stringify(next)).catch(() => {});
      } else {
        setStatus('Today’s edition is still being published. Ghosty will check again shortly.');
      }
    } catch {
      if (mounted.current && !isCurrent(current.current)) {
        setStatus('Could not load today’s books. Check your connection and try again.');
      }
    } finally {
      clearTimeout(deadline);
      if (request.current === controller) request.current = null;
      if (mounted.current) {
        setLoading(false);
        timer.current = setTimeout(refreshFeed, Math.max(100, delay));
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    AsyncStorage.getItem(EDITION_KEY).then((value) => {
      if (!mounted.current || !value) return;
      const previous = JSON.parse(value);
      if (isCurrent(previous)) {
        current.current = previous;
        setEdition(previous);
      }
    }).catch(() => {}).finally(refresh);
    const onAppState = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') refresh();
    });
    return () => {
      mounted.current = false;
      request.current?.abort();
      clearTimeout(timer.current);
      onAppState.remove();
    };
  }, [refresh]);

  return { edition, status, loading, refresh };
}

function useLibrary() {
  const [library, setLibrary] = useState(EMPTY_LIBRARY);
  const [ready, setReady] = useState(false);
  const latest = useRef(EMPTY_LIBRARY);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(LIBRARY_KEY).then((value) => {
      if (!mounted || !value) return;
      latest.current = { ...EMPTY_LIBRARY, ...JSON.parse(value) };
      setLibrary(latest.current);
    }).catch(() => {}).finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);

  function update(change) {
    latest.current = change(latest.current);
    setLibrary(latest.current);
    AsyncStorage.setItem(LIBRARY_KEY, JSON.stringify(latest.current)).catch(() => {});
  }

  return { library, ready, update };
}

function Feature({ book, onOpen, saved, onSave }) {
  return (
    <View style={styles.feature}>
      <View style={styles.featureCopy}>
        <Text style={styles.featureEyebrow}>Featured pick</Text>
        <Text style={styles.featureTitle}>{book.title}</Text>
        <Text style={styles.author}>{book.author}</Text>
        <Text style={styles.meta}>{bookMeta(book)}</Text>
        <View style={styles.featureActions}>
          <ActionButton label="Read" onPress={onOpen} />
          <IconButton icon="bookmark" label={saved ? 'Remove bookmark' : 'Bookmark book'} active={saved} onPress={onSave} />
        </View>
      </View>
      <Cover book={book} large />
    </View>
  );
}

function BookRow({ book, onOpen, saved, onSave, read }) {
  return (
    <View style={styles.bookRow}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Read ${book.title}`} onPress={onOpen}
        style={({ pressed }) => [styles.rowAction, pressed && ui.pressed]}>
        <Cover book={book} />
        <View style={styles.rowCopy}>
          <Text style={styles.bookTitle}>{book.title}</Text>
          <Text style={styles.author}>{book.author}</Text>
          <Text style={styles.meta}>{read ? 'Finished · ' : ''}{bookMeta(book)}</Text>
        </View>
      </Pressable>
      <IconButton icon="bookmark" label={saved ? `Remove ${book.title} from saved` : `Bookmark ${book.title}`}
        active={saved} onPress={onSave} />
    </View>
  );
}

function Ghosty() {
  const { edition, status, loading, refresh } = useEdition();
  const { library, ready, update } = useLibrary();
  const [page, setPage] = useState('Today');
  const [reading, setReading] = useState(null);
  const today = edition?.books ?? [];
  const isToday = page === 'Today';
  const featured = isToday ? today[0] : null;
  const books = isToday ? today.slice(1) : Object.values(library.saved).reverse();
  const completed = today.filter((book) => library.read[book.id]).length;

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (reading) setReading(null);
      else if (!isToday) setPage('Today');
      else return false;
      return true;
    });
    return () => back.remove();
  }, [reading, isToday]);

  function toggleBookmark(book) {
    update((previous) => {
      const saved = { ...previous.saved };
      if (saved[book.id]) delete saved[book.id];
      else saved[book.id] = book;
      return { ...previous, saved };
    });
  }

  if (reading) {
    return (
      <Reader key={reading.id} book={reading} library={library} update={update}
        onClose={() => setReading(null)} onSave={() => toggleBookmark(reading)} />
    );
  }

  return (
    <SafeAreaView style={ui.screen}>
      <View style={styles.header}>
        <View style={styles.brand}>
          <View style={styles.logo}><Icon name="ghost" color={colors.onAccent} size={24} /></View>
          <Text style={styles.brandText}>Ghosty.</Text>
        </View>
        <View style={styles.tabs}>
          {['Today', 'Saved'].map((tab) => (
            <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: tab === page }}
              onPress={() => setPage(tab)} style={[styles.tab, tab === page && styles.selectedTab]}>
              <Text style={[styles.tabLabel, tab === page && styles.selectedLabel]}>{tab}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.shelf}
        refreshControl={isToday ? <RefreshControl refreshing={loading && Boolean(featured)} onRefresh={refresh}
          colors={[colors.onAccent]} progressBackgroundColor={colors.accent} /> : undefined}>
        <View style={styles.heading}>
          {isToday && <Text style={styles.date}>{dateFormat.format(edition ? new Date(`${edition.date}T12:00:00+05:30`) : new Date())}</Text>}
          <Text accessibilityRole="header" style={styles.title}>{isToday ? 'The Daily Five' : 'Your saved books'}</Text>
          <Text style={styles.author}>{isToday ? 'Five books to read or listen to today.' : 'Your library stays on this phone.'}</Text>
        </View>
        {ready && featured && <Feature key={featured.id} book={featured} saved={Boolean(library.saved[featured.id])}
          onOpen={() => setReading(featured)} onSave={() => toggleBookmark(featured)} />}
        {ready && featured && <View style={styles.sectionHeading}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>More in this edition</Text>
          <Text style={styles.meta}>{completed} of 5 read</Text>
        </View>}
        {ready && books.map((book) => <BookRow key={book.id} book={book} read={Boolean(library.read[book.id])}
          saved={Boolean(library.saved[book.id])} onOpen={() => setReading(book)} onSave={() => toggleBookmark(book)} />)}
        {(!ready || (isToday && !featured && loading)) && <ActivityIndicator style={styles.loading} color={colors.accent} />}
        {ready && isToday && !featured && !loading && <View style={styles.empty}>
          <Text accessibilityLiveRegion="polite" style={styles.author}>{status}</Text>
          <ActionButton label="Try again" secondary onPress={refresh} />
        </View>}
        {ready && !isToday && books.length === 0 && <View style={styles.empty}>
          <Text style={styles.author}>Tap a bookmark on today’s books to save a reading.</Text>
          <ActionButton label="Browse today’s books" secondary onPress={() => setPage('Today')} />
        </View>}
        {isToday && featured && <Text style={styles.footer}>New picks every midnight IST</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><StatusBar style="light" /><Ghosty /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  header: { minHeight: 65, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 8, paddingHorizontal: 20, borderBottomColor: colors.line, borderBottomWidth: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { backgroundColor: colors.accent, width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  brandText: { color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.7 },
  tabs: { flexDirection: 'row', borderRadius: 23, backgroundColor: colors.surface, padding: 3 },
  tab: { minHeight: 40, borderRadius: 20, paddingHorizontal: 11, justifyContent: 'center' },
  selectedTab: { backgroundColor: colors.feature },
  tabLabel: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  selectedLabel: { color: colors.accent },
  shelf: { paddingHorizontal: 20, paddingBottom: 26, alignSelf: 'center', width: '100%', maxWidth: 570 },
  heading: { paddingTop: 27, paddingBottom: 20, gap: 5 },
  date: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  title: { color: colors.text, fontFamily: 'serif', fontSize: 40, letterSpacing: -1.6 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 16, borderRadius: 21, backgroundColor: colors.feature },
  featureCopy: { flex: 1, gap: 4 },
  featureEyebrow: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  featureTitle: { color: colors.text, fontFamily: 'serif', fontSize: 28, lineHeight: 32, letterSpacing: -0.65 },
  featureActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, marginTop: 8 },
  author: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  meta: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  sectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 6,
    flexWrap: 'wrap', paddingTop: 24, paddingBottom: 8 },
  sectionTitle: { color: colors.text, fontFamily: 'serif', fontSize: 22 },
  bookRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11,
    borderBottomColor: colors.line, borderBottomWidth: 1 },
  rowAction: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowCopy: { flex: 1, gap: 2 },
  bookTitle: { color: colors.text, fontWeight: '700', fontSize: 16, lineHeight: 21 },
  loading: { marginTop: 24 },
  empty: { borderColor: colors.line, borderWidth: 1, borderRadius: 15, alignItems: 'flex-start', padding: 17, gap: 13 },
  footer: { color: colors.muted, fontSize: 12, marginTop: 19 },
});
