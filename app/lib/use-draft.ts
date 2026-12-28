import * as React from 'react';

/**
 * A text field over a stored value. What is typed is saved after a pause, on leaving the field and on leaving
 * the screen; a change that arrives from another phone shows only while the person is not typing.
 */
export function useDraft(value: string, save: (text: string) => void) {
  const [draft, setDraft] = React.useState(value);
  const pending = React.useRef<string | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveRef = React.useRef(save);
  saveRef.current = save;

  React.useEffect(() => {
    if (pending.current === null) setDraft(value);
  }, [value]);

  const flush = React.useCallback(() => {
    clearTimeout(timer.current);
    if (pending.current === null) return;
    saveRef.current(pending.current);
    pending.current = null;
  }, []);
  React.useEffect(() => flush, [flush]);

  const onChangeText = React.useCallback(
    (text: string) => {
      setDraft(text);
      pending.current = text;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 600);
    },
    [flush],
  );

  return { value: draft, onChangeText, onBlur: flush };
}
