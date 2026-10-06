import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * After a failed submit, move focus to the first invalid field so keyboard and
 * screen-reader users land on it.
 *
 * Call the returned function after setting errors. The focus happens in an effect,
 * i.e. after React has rendered aria-invalid onto the field. (Focusing right away
 * works for errors set during the submit event, but not for errors that arrive
 * later from the server, because React has not rendered them yet.)
 */
export function useFocusFirstInvalid(formRef: RefObject<HTMLFormElement | null>): () => void {
  const [request, setRequest] = useState(0);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [request, formRef]);

  return () => {
    setRequest((n) => n + 1);
  };
}
