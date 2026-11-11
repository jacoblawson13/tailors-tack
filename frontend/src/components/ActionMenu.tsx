import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface MenuItem {
  label: string;
  onSelect: () => void;
}

interface Position {
  x: number;
  y: number;
}

/**
 * Open and close state for one item's menu, opened from its ⋯ button or by
 * right-clicking the item. Either way, closing it returns focus to the ⋯ button.
 */
export function useActionMenu() {
  const [position, setPosition] = useState<Position | null>(null);
  return {
    buttonId: useId(),
    open: position !== null,
    position,
    openBelow: (button: HTMLElement) => {
      const box = button.getBoundingClientRect();
      setPosition({ x: box.left, y: box.bottom });
    },
    openAt: (x: number, y: number) => {
      setPosition({ x, y });
    },
    close: () => {
      setPosition(null);
    },
  };
}

/** The ⋯ button that opens an item's menu, for touch screens and keyboards. */
export function MenuButton({
  menu,
  label,
}: {
  menu: ReturnType<typeof useActionMenu>;
  label: string;
}) {
  return (
    <button
      id={menu.buttonId}
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={menu.open}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-xl font-bold text-ink hover:bg-wash"
      onClick={(event) => {
        if (menu.open) menu.close();
        else menu.openBelow(event.currentTarget);
      }}
    >
      <span aria-hidden="true">⋯</span>
    </button>
  );
}

/**
 * A pop-up menu at a point on screen. Arrow keys move between items, Enter
 * chooses, Escape or Tab or a click elsewhere closes it.
 */
export function ActionMenu({
  menu,
  label,
  items,
}: {
  menu: ReturnType<typeof useActionMenu>;
  label: string;
  items: MenuItem[];
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [place, setPlace] = useState<Position | null>(menu.position);

  const closeAndRefocus = () => {
    menu.close();
    document.getElementById(menu.buttonId)?.focus();
  };

  // Keep the whole menu on screen, even when opened near an edge.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !menu.position) return;
    const box = list.getBoundingClientRect();
    setPlace({
      x: Math.max(8, Math.min(menu.position.x, window.innerWidth - box.width - 8)),
      y: Math.max(8, Math.min(menu.position.y, window.innerHeight - box.height - 8)),
    });
  }, [menu.position]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!listRef.current?.contains(event.target as Node)) menu.close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
    // Only on opening; `menu` is a new object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const move = (step: number | "first" | "last") => {
    const options = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    const at = options.indexOf(document.activeElement as HTMLElement);
    const next =
      step === "first"
        ? 0
        : step === "last"
          ? options.length - 1
          : (at + step + options.length) % options.length;
    options[next]?.focus();
  };

  // Hover transforms on project and library tiles make nested fixed menus jump.
  // Keep the menu positioned relative to the viewport instead of the tile.
  return createPortal(
    <ul
      ref={listRef}
      role="menu"
      aria-label={label}
      style={{ left: place?.x, top: place?.y }}
      className="fixed z-50 min-w-48 rounded-card border border-line bg-surface py-1 shadow-card"
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") move(1);
        else if (event.key === "ArrowUp") move(-1);
        else if (event.key === "Home") move("first");
        else if (event.key === "End") move("last");
        else if (event.key === "Escape") closeAndRefocus();
        else if (event.key === "Tab") menu.close();
        else return;
        if (event.key !== "Tab") event.preventDefault();
      }}
    >
      {items.map((item) => (
        <li key={item.label} role="none">
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="block min-h-11 w-full px-4 text-left hover:bg-wash focus:bg-wash"
            onClick={() => {
              closeAndRefocus();
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        </li>
      ))}
    </ul>,
    document.body,
  );
}
