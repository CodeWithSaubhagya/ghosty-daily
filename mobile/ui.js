import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export const colors = {
  background: '#15121c',
  surface: '#211b2c',
  feature: '#2e2140',
  line: '#40344e',
  text: '#f4edf6',
  muted: '#c0b4ca',
  accent: '#d5bdff',
  onAccent: '#2b1944',
};

const paths = {
  ghost: 'M6 13a6 6 0 0 1 12 0v5l-3-2-3 2-3-2-3 2z',
  previous: 'M4 5h3v14H4zm15 0v14L8 12z',
  next: 'M17 5h3v14h-3zM5 5l11 7-11 7z',
  play: 'M7 4.5 20 12 7 19.5z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  back: 'M20 11H7.8l5.1-5.1-1.4-1.4L4 12l7.5 7.5 1.4-1.4L7.8 13H20z',
  bookmark: 'M6 4h12v16l-6-4-6 4z',
};

export function Icon({ name, color = colors.accent, size = 21, outline = false }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path d={paths[name]} fill={outline ? 'none' : color} stroke={outline ? color : undefined}
        strokeWidth={outline ? 1.7 : undefined} strokeLinejoin="round" />
      {name === 'ghost' && <Path d="M9 12h2v2H9zm4 0h2v2h-2z" fill={colors.accent} />}
    </Svg>
  );
}

export function IconButton({ icon, label, onPress, active, disabled }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress}
      style={({ pressed }) => [ui.iconButton, active && ui.active, disabled && ui.disabled, pressed && ui.pressed]}
    >
      <Icon name={icon} color={active ? colors.onAccent : colors.accent} outline={icon === 'bookmark' && !active} />
    </Pressable>
  );
}

export function ActionButton({ label, onPress, icon, secondary = false, disabled = false, style }) {
  const ink = secondary ? colors.accent : colors.onAccent;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [ui.action, secondary && ui.secondary, style, disabled && ui.disabled, pressed && ui.pressed]}>
      {icon && <Icon name={icon} color={ink} />}
      <Text style={[ui.actionLabel, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

export function Cover({ book, large = false }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <View style={[ui.cover, large && ui.largeCover]} accessible={false}>
      {book.coverId && !failed ? (
        <Image source={{ uri: `https://covers.openlibrary.org/b/id/${book.coverId}-M.jpg?default=false` }}
          onError={() => setFailed(true)} resizeMode="cover" style={StyleSheet.absoluteFill} />
      ) : (
        <Text numberOfLines={5} style={[ui.coverTitle, large && ui.largeCoverTitle]}>{book.title}</Text>
      )}
    </View>
  );
}

export function bookMeta(book) {
  return `${Math.ceil(book.wordCount / 200)} min read · ${book.chapters.length} chapters`;
}

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.35 },
  iconButton: { width: 46, height: 46, borderRadius: 23, borderColor: colors.line, borderWidth: 1,
    backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  active: { backgroundColor: colors.accent, borderColor: colors.accent },
  action: { minHeight: 46, borderRadius: 24, backgroundColor: colors.accent, paddingVertical: 9, paddingHorizontal: 15,
    flexDirection: 'row', gap: 7, justifyContent: 'center', alignItems: 'center' },
  secondary: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  actionLabel: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  cover: { width: 61, aspectRatio: 0.69, overflow: 'hidden', borderRadius: 5, justifyContent: 'center',
    backgroundColor: '#715596', padding: 5 },
  largeCover: { width: 97, padding: 8, borderRadius: 7 },
  coverTitle: { fontFamily: 'serif', color: '#fff1e5', fontWeight: '700', fontSize: 10, lineHeight: 12 },
  largeCoverTitle: { fontSize: 15, lineHeight: 18 },
});
