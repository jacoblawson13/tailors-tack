import { useId, useState, type KeyboardEvent } from "react";

import { Button } from "./Button";

export const DESIGNER_TAG_PRESETS = [
  "Bridal",
  "Casual",
  "Couture",
  "Everyday",
  "Formal",
  "Kidswear",
  "Loungewear",
  "Outerwear",
  "Workwear",
  "Weekend",
] as const;

export function DesignerTagsField({
  value,
  onChange,
  savedTags = [],
  disabled = false,
  customTagValue,
  onCustomTagChange,
  compact = false,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  savedTags?: string[];
  disabled?: boolean;
  customTagValue?: string;
  onCustomTagChange?: (tag: string) => void;
  compact?: boolean;
}) {
  const id = useId();
  const [localCustomTag, setLocalCustomTag] = useState("");
  const customTag = customTagValue ?? localCustomTag;
  const setCustomTag = (next: string) => {
    if (onCustomTagChange) onCustomTagChange(next);
    else setLocalCustomTag(next);
  };
  const [message, setMessage] = useState<string | null>(null);
  const availableTags = [
    ...DESIGNER_TAG_PRESETS,
    ...savedTags.filter(
      (tag) => !DESIGNER_TAG_PRESETS.some((preset) => preset.toLowerCase() === tag.toLowerCase()),
    ),
  ];

  function toggle(tag: string, checked: boolean) {
    onChange(
      checked
        ? [...value, tag]
        : value.filter((selected) => selected.toLowerCase() !== tag.toLowerCase()),
    );
  }

  function addCustomTag() {
    const tag = customTag.trim();
    if (!tag) {
      setMessage("Enter a Designer Tag.");
      return;
    }
    if (value.some((selected) => selected.toLowerCase() === tag.toLowerCase())) {
      setMessage("That Designer Tag is already selected.");
      return;
    }
    onChange([...value, tag]);
    setCustomTag("");
    setMessage(null);
  }

  function handleCustomKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      addCustomTag();
    }
  }

  return (
    <fieldset className="space-y-3">
      <legend className="font-medium">Designer Tags</legend>
      <div
        className={
          compact
            ? "grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-5"
            : "grid grid-cols-2 gap-2 sm:grid-cols-3"
        }
      >
        {availableTags.map((tag, index) => {
          const checkboxId = `${id}-tag-${String(index)}`;
          const checked = value.some((selected) => selected.toLowerCase() === tag.toLowerCase());
          return (
            <label key={tag} htmlFor={checkboxId} className="flex min-h-11 items-center gap-2">
              <input
                id={checkboxId}
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(event) => {
                  toggle(tag, event.target.checked);
                }}
              />
              {tag}
            </label>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label htmlFor={`${id}-custom`} className="mb-1 block text-sm">
            Custom Designer Tag
          </label>
          <input
            id={`${id}-custom`}
            value={customTag}
            disabled={disabled}
            onChange={(event) => {
              setCustomTag(event.target.value);
              setMessage(null);
            }}
            onKeyDown={handleCustomKeyDown}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? `${id}-message` : undefined}
            className="min-h-11 w-full rounded-md border border-ink/30 bg-white px-3"
          />
        </div>
        <Button type="button" variant="secondary" disabled={disabled} onClick={addCustomTag}>
          Add tag
        </Button>
      </div>
      {message && (
        <p id={`${id}-message`} role="alert" className="text-sm">
          {message}
        </p>
      )}
      {value.length > 0 && (
        <ul aria-label="Selected Designer Tags" className="flex flex-wrap gap-2">
          {value.map((tag) => (
            <li key={tag}>
              <Button
                type="button"
                variant="secondary"
                aria-label={`Remove ${tag}`}
                disabled={disabled}
                onClick={() => {
                  toggle(tag, false);
                }}
              >
                {tag} ×
              </Button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
