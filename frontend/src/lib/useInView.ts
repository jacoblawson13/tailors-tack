import { useEffect, useState, type RefObject } from "react";

/**
 * Whether the element overlaps the browser window, grown or shrunk by
 * `rootMargin` (CSS margin syntax). "100% 0px" means "within one screen of being
 * visible"; "-50% 0px" shrinks the window to the line across its middle.
 */
export function useInView(ref: RefObject<Element | null>, rootMargin: string): boolean {
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries.at(-1);
        if (latest) setInView(latest.isIntersecting);
      },
      { rootMargin },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref, rootMargin]);

  return inView;
}
