import { createTheme } from '@uiw/codemirror-themes';
import { tags as t } from '@lezer/highlight';

/** Light CodeMirror theme in the Meadow palette: paper background, ink text, blue caret. */
export const meadowEditorTheme = createTheme({
  theme: 'light',
  settings: {
    background: '#ffffff',
    foreground: '#0b0b0f',
    caret: '#1b48e8',
    selection: 'rgba(27,72,232,.14)',
    selectionMatch: 'rgba(27,72,232,.08)',
    lineHighlight: 'rgba(27,72,232,.035)',
    gutterBackground: '#fafafb',
    gutterForeground: 'rgba(11,11,15,.32)',
    gutterBorder: '#ececef',
    fontFamily: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  styles: [
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.modifier], color: '#12319e', fontWeight: '500' },
    { tag: [t.string, t.special(t.string)], color: '#0f6239' },
    { tag: [t.number, t.bool, t.null], color: '#b45309' },
    { tag: [t.comment, t.lineComment, t.blockComment], color: '#8a8a94', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: '#1b48e8' },
    { tag: [t.typeName, t.className, t.namespace], color: '#7a3fb0' },
    { tag: [t.operator, t.punctuation, t.bracket], color: 'rgba(11,11,15,.6)' },
    { tag: [t.variableName, t.propertyName], color: '#0b0b0f' },
  ],
});
