// A text field only knows LF. GitHub keeps CRLF from its own site, so an edit must give back the endings it found.
const BREAK = /\r\n|\r|\n/;

export const plain = (text: string) => text.replace(/\r\n?/g, "\n");

/** The edited text with the line endings of the original. Lines that are new get the kind that is most used. */
export function withEndings(original: string, edited: string) {
  if (!original.includes("\r")) return edited;
  const was = original.split(BREAK);
  const ends = original.match(new RegExp(BREAK, "g")) ?? [];
  const now = edited.split("\n");
  const usual = ends.filter((e) => e === "\r\n").length * 2 >= ends.length ? "\r\n" : "\n";
  const most = Math.min(was.length, now.length);
  let top = 0;
  while (top < most && was[top] === now[top]) top++;
  let end = 0;
  while (end < most - top && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return now
    .map((line, i) => {
      if (i === now.length - 1) return line;
      const from = i < top ? i : i >= now.length - end ? was.length - now.length + i : -1;
      return line + (ends[from] ?? usual);
    })
    .join("");
}
