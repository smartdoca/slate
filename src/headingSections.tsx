import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Editor, Element, Range, Transforms } from "slate";
import { ReactEditor } from "slate-react";
import type { EditorLanguagePack, EditorValue, ParagraphElement, RichEditor } from "./types";
import { translate } from "./i18n";
import { blockElement } from "./codeSelection";
import "./headingSections.css";

type FoldState = ParagraphElement["foldState"];
type Section = { id: string; level: number; heading: number; end: number; foldState: FoldState };
type ViewOverride = { foldState: FoldState; expanded: boolean };
type Control = { element: HTMLElement; id: string; expanded: boolean };
const foldedAttribute = "data-sk-section-folded";
const blockSelector = '[data-slate-node="element"]';

function sections(value: EditorValue, firstLineTitle: boolean) {
  const result: Section[] = [];
  const parents: Section[] = [];
  value.forEach((block, index) => {
    if ((firstLineTitle && index === 0) || !Element.isElement(block) || block.type !== "paragraph" || !block.title) return;
    const level = Number(block.title.slice(1));
    while (parents.length && parents.at(-1)!.level >= level) parents.pop()!.end = index;
    const section = { id: block.id, level, heading: index, end: value.length, foldState: block.foldState };
    result.push(section);
    parents.push(section);
  });
  return result.filter(({ heading, end }) => end > heading + 1);
}

function editableRoot(host: HTMLElement | null) {
  return host?.querySelector<HTMLElement>(".sk-page > [data-slate-editor]") ?? null;
}

function topLevelBlocks(root: HTMLElement) {
  return Array.from(root.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement && child.matches(blockSelector),
  );
}

function containsRange(section: Section, first: number, last: number) {
  return first < section.end && last > section.heading;
}

function setViewExpanded(overrides: Map<string, ViewOverride>, section: Section, expanded: boolean) {
  if (expanded === (section.foldState !== "collapsed")) overrides.delete(section.id);
  else overrides.set(section.id, { foldState: section.foldState, expanded });
}

function isExpanded(section: Section, override?: ViewOverride) {
  return override && override.foldState === section.foldState
    ? override.expanded
    : section.foldState !== "collapsed";
}

function activeEditRange(root: HTMLElement, blocks: HTMLElement[], editor: RichEditor): [number, number] | undefined {
  const active = root.ownerDocument.activeElement;
  if (active?.matches("textarea, input") && root.contains(active)) {
    const index = blocks.findIndex((block) => block.contains(active));
    if (index >= 0) return [index, index];
  }
  if (editor.selection && ReactEditor.isFocused(editor)) {
    const [start, end] = Range.edges(editor.selection);
    return [start.path[0], end.path[0]];
  }
}

export function useHeadingSections(
  host: RefObject<HTMLElement | null>,
  editor: RichEditor,
  enabled: boolean,
  firstLineTitle: boolean,
  revision: number,
  language: EditorLanguagePack,
  readOnly: boolean,
) {
  const overrides = useRef(new Map<string, ViewOverride>());
  const bounds = useRef<Section[]>([]);
  const folded = useRef<Section[]>([]);
  const [controls, setControls] = useState<Control[]>([]);

  const refresh = useCallback(() => {
    const root = editableRoot(host.current);
    if (!root || !enabled) return;
    const blocks = topLevelBlocks(root);
    bounds.current = sections(editor.children as EditorValue, firstLineTitle);
    const headings = new Map(bounds.current.map((section) => [section.heading, section]));
    const nextOverrides = new Map<string, ViewOverride>();
    const activeRange = readOnly ? undefined : activeEditRange(root, blocks, editor);
    const next: Control[] = [];
    const nextFolded: Section[] = [];
    let hiddenUntil = 0;
    blocks.forEach((element, index) => {
      const hidden = index < hiddenUntil;
      if (element.hasAttribute(foldedAttribute) !== hidden)
        element.toggleAttribute(foldedAttribute, hidden);
      const section = headings.get(index);
      if (!section || section.id !== element.dataset.blockId) return;
      const override = overrides.current.get(section.id);
      let expanded = isExpanded(section, override);
      if (override && override.foldState === section.foldState) nextOverrides.set(section.id, override);
      // An incoming fold must leave an active local edit visible.
      if (!expanded && activeRange && containsRange(section, ...activeRange)) {
        expanded = true;
        setViewExpanded(nextOverrides, section, true);
      }
      if (!expanded) {
        hiddenUntil = Math.max(hiddenUntil, section.end);
        nextFolded.push(section);
      }
      next.push({ element, id: section.id, expanded });
    });
    overrides.current = nextOverrides;
    folded.current = nextFolded;
    setControls((previous) => previous.length === next.length && previous.every(
      (control, index) => control.element === next[index].element && control.id === next[index].id && control.expanded === next[index].expanded,
    ) ? previous : next);
  }, [editor, enabled, firstLineTitle, host, readOnly]);

  const revealBetween = useCallback((first: number, last: number) => {
    if (!enabled) return;
    let changed = false;
    for (const section of folded.current) {
      if (containsRange(section, first, last)) {
        setViewExpanded(overrides.current, section, true);
        changed = true;
      }
    }
    if (changed) refresh();
  }, [enabled, refresh]);

  const revealBlock = useCallback((blockId: string) => {
    const block = blockElement(host.current, blockId);
    const root = editableRoot(host.current);
    const top = block?.closest<HTMLElement>(`[data-slate-editor] > ${blockSelector}`);
    if (root && top && top.hasAttribute(foldedAttribute)) {
      const index = topLevelBlocks(root).indexOf(top);
      if (index >= 0) revealBetween(index, index);
    }
    return block;
  }, [host, revealBetween]);

  const revealSelection = useCallback((direction?: "backward" | "forward") => {
    if (!enabled || !folded.current.length || !editor.selection || !ReactEditor.isFocused(editor)) return;
    const [start, end] = Range.edges(editor.selection);
    let first = start.path[0], last = end.path[0];
    if (first === undefined || last === undefined) return;
    if (direction && Range.isCollapsed(editor.selection)) {
      if (direction === "backward" && Editor.isStart(editor, start, [first])) first--;
      if (direction === "forward" && Editor.isEnd(editor, end, [last])) last++;
    }
    revealBetween(first, last);
  }, [editor, enabled, revealBetween]);

  useLayoutEffect(refresh, [refresh, revision]);
  useLayoutEffect(() => {
    const root = editableRoot(host.current);
    if (!root || !enabled) return;
    const beforeInput = (event: InputEvent) => revealSelection(
      event.inputType?.endsWith("Backward") ? "backward"
        : event.inputType?.endsWith("Forward") ? "forward" : undefined,
    );
    root.addEventListener("beforeinput", beforeInput, true);
    return () => {
      root.removeEventListener("beforeinput", beforeInput, true);
      root.querySelectorAll(`[${foldedAttribute}]`).forEach((element) => element.removeAttribute(foldedAttribute));
    };
  }, [enabled, host, revealSelection]);

  const view = enabled && controls.map(({ element, id, expanded }) => {
    const label = translate(language, expanded ? "section.collapse" : "section.expand");
    return createPortal(
      <button
        type="button"
        className="sk-section-toggle"
        aria-expanded={expanded}
        aria-label={label}
        title={label}
        contentEditable={false}
        onClick={(event) => {
          event.stopPropagation();
          const section = bounds.current.find((candidate) => candidate.id === id);
          if (!section) return;
          const heading = editor.children[section.heading];
          if (!Element.isElement(heading) || heading.id !== id || heading.type !== "paragraph" || !heading.title) return;
          event.currentTarget.focus({ preventScroll: true });
          if (expanded && editor.selection) {
            const [start, end] = Range.edges(editor.selection);
            if (containsRange(section, start.path[0], end.path[0])) Transforms.deselect(editor);
          }
          if (readOnly) {
            setViewExpanded(overrides.current, section, !expanded);
          } else {
            overrides.current.delete(id);
            const foldState = expanded ? "collapsed" : "expanded";
            if (heading.foldState !== foldState) Transforms.setNodes<ParagraphElement>(editor, { foldState }, { at: [section.heading] });
          }
          refresh();
        }}
      >
        {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>,
      element,
      id,
    );
  });

  return { view, revealBlock, revealSelection };
}
