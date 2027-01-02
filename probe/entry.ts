import { createSlateEditor } from "platejs";
import { MarkdownPlugin } from "@platejs/markdown";
import { BaseBasicBlocksPlugin, BaseBasicMarksPlugin } from "@platejs/basic-nodes";
import { BaseTablePlugin, BaseTableRowPlugin, BaseTableCellPlugin, BaseTableCellHeaderPlugin } from "@platejs/table";
import { BaseLinkPlugin } from "@platejs/link";
import { BaseListPlugin } from "@platejs/list-classic";
import { BaseCodeBlockPlugin, BaseCodeLinePlugin } from "@platejs/code-block";
import { BaseImagePlugin } from "@platejs/media";
import remarkGfm from "remark-gfm";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Image from "@tiptap/extension-image";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Markdown } from "@tiptap/markdown";
import { withEndings } from "../src/lib/endings";

const plate = (text: string) => {
  const editor = createSlateEditor({
    plugins: [BaseBasicBlocksPlugin, BaseBasicMarksPlugin, BaseTablePlugin, BaseTableRowPlugin, BaseTableCellPlugin, BaseTableCellHeaderPlugin, BaseLinkPlugin, BaseListPlugin, BaseCodeBlockPlugin, BaseCodeLinePlugin, BaseImagePlugin, MarkdownPlugin.configure({ options: { remarkPlugins: [remarkGfm] } })],
  } as never) as any;
  editor.tf.setValue(editor.api.markdown.deserialize(text));
  return editor.api.markdown.serialize() as string;
};
const tiptap = (text: string) => {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [StarterKit, TableKit, TaskList, TaskItem.configure({ nested: true }), Image, Details, DetailsSummary, DetailsContent, Markdown],
    content: text,
    contentType: "markdown",
  } as never) as any;
  const out = editor.getMarkdown() as string;
  editor.destroy();
  return out;
};
const field = (text: string) => {
  const t = document.createElement("textarea");
  document.body.append(t);
  t.value = text;
  const out = withEndings(text, t.value);
  t.remove();
  return out;
};
const added = (text: string) => {
  const t = document.createElement("textarea");
  document.body.append(t);
  t.value = text;
  t.focus();
  t.setSelectionRange(t.value.length, t.value.length);
  document.execCommand("insertText", false, " x");
  const out = withEndings(text, t.value);
  t.remove();
  return out.endsWith(" x") ? out.slice(0, -2) : "";
};
(window as any).probe = { plate, tiptap, field, added };
