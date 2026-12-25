// Text in Inter, the stand-in for the iPhone app's San Francisco (which is
// licensed for Apple devices only). The font is built into the app: see
// expo-font in app.json. The web keeps its own font (text.web.tsx).

import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';

export function Text({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={[styles.inter, style]} />;
}

export function TextInput({ style, ...rest }: TextInputProps) {
  return <RNTextInput {...rest} style={[styles.inter, style]} />;
}

const styles = StyleSheet.create({ inter: { fontFamily: 'Inter' } });
