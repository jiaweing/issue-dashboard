import { ariaOfKeys, type Shortcut, textOfKeys } from "@/lib/shortcuts"

// Every key of the board. The keys themselves, the tooltips, the menus, Ctrl K and the list behind ? all read this.
const list = {
  commands: { group: "Find", text: "Search and commands", keys: ["Mod+K"], words: "find palette menu", whileTyping: true },
  pin: { group: "Find", text: "Pin in a list, or unpin", keys: ["Mod+D"], words: "favorite star keep repo label", isElsewhere: true },
  forget: { group: "Find", text: "Remove from recent", keys: ["Delete"], words: "forget clear history list", isElsewhere: true },
  find: { group: "Find", text: "Filter this panel", keys: ["/"], words: "search text narrow" },
  help: { group: "Find", text: "All shortcuts", keys: ["?"], words: "help keyboard hotkeys keys" },
  toRepos: { group: "Find", text: "Go to repos", keys: ["G R"], words: "jump page panel repositories" },
  toUpdates: { group: "Find", text: "Go to updates", keys: ["G U"], words: "jump page panel issues latest" },
  toClosed: { group: "Find", text: "Go to closed", keys: ["G C"], words: "jump page panel done" },
  toStats: { group: "Find", text: "Go to stats", keys: ["G S"], words: "jump page charts numbers statistics" },

  next: { group: "Move", text: "Next card or issue", keys: ["J", "ArrowDown"], words: "down", repeats: true },
  previous: { group: "Move", text: "Previous card or issue", keys: ["K", "ArrowUp"], words: "up", repeats: true },
  left: { group: "Move", text: "Panel on the left", keys: ["ArrowLeft", "Shift+H"], words: "column list", repeats: true },
  right: { group: "Move", text: "Panel on the right", keys: ["ArrowRight", "Shift+L"], words: "column list", repeats: true },
  ends: { group: "Move", text: "First or last card", keys: ["Home", "End"], words: "top bottom", isElsewhere: true },
  open: { group: "Move", text: "Open", keys: ["Enter"], words: "read show", isElsewhere: true },
  peek: { group: "Move", text: "Peek at the latest comment", keys: ["Space"], words: "preview look" },
  back: { group: "Move", text: "One step back", keys: ["Escape"], words: "close clear cancel" },

  pick: { group: "Select", text: "Select", keys: ["X"], words: "pick mark tick unselect" },
  pickTo: { group: "Select", text: "Select up to here", keys: ["Shift+X"], words: "pick range" },
  pickMore: { group: "Select", text: "Select the next one too", keys: ["Shift+ArrowDown", "Shift+ArrowUp"], words: "pick range", isElsewhere: true },
  pickAll: { group: "Select", text: "Select all", keys: ["Mod+A"], words: "pick everything" },

  create: { group: "Change", text: "New issue", keys: ["C"], words: "create add write bug" },
  rename: { group: "Change", text: "Rename", keys: ["E", "F2"], words: "edit title name" },
  reply: { group: "Change", text: "Reply", keys: ["R"], words: "comment answer write" },
  assign: { group: "Change", text: "Assign", keys: ["A"], words: "people person owner" },
  labels: { group: "Change", text: "Labels", keys: ["L"], words: "tags" },
  priority: { group: "Change", text: "Priority", keys: ["P"], words: "urgent high low label" },
  type: { group: "Change", text: "Type", keys: ["T"], words: "kind bug feature label" },
  state: { group: "Change", text: "Close or reopen", keys: ["S"], words: "state status done finish" },
  undo: { group: "Change", text: "Undo", keys: ["Mod+Z"], words: "revert back" },
  copy: { group: "Change", text: "Copy link", keys: ["Mod+C"], words: "url address share" },
  github: { group: "Change", text: "Open on GitHub", keys: ["O"], words: "browser external" },

  send: { group: "Write", text: "Send or save", keys: ["Mod+Enter"], words: "comment submit labels people", isElsewhere: true },
  bold: { group: "Write", text: "Bold", keys: ["Mod+B"], words: "format strong", isElsewhere: true },
  italic: { group: "Write", text: "Italic", keys: ["Mod+I"], words: "format", isElsewhere: true },
  code: { group: "Write", text: "Code", keys: ["Mod+E"], words: "format", isElsewhere: true },
  link: { group: "Write", text: "Link", keys: ["Mod+K"], words: "format url address", isElsewhere: true },
  preview: { group: "Write", text: "Preview", keys: ["Mod+Shift+P"], words: "look see markdown", isElsewhere: true },
  insert: { group: "Write", text: "Insert a table, list or code", keys: ["/"], words: "format heading quote task block slash", isElsewhere: true },
  mention: { group: "Write", text: "Mention a person", keys: ["@"], words: "people name at", isElsewhere: true },
  refer: { group: "Write", text: "Link an issue or pull request", keys: ["#"], words: "number reference", isElsewhere: true },
  emoji: { group: "Write", text: "Emoji", keys: [":"], words: "smile face picture", isElsewhere: true },
  movePanel: { group: "Panels", text: "Move the panel", keys: ["Mod+ArrowLeft", "Mod+ArrowRight"], words: "order drag column", isElsewhere: true },
} satisfies Record<string, Shortcut>

export type KeyId = keyof typeof list
export const KEYS: Readonly<Record<KeyId, Shortcut>> = list

export const textOfKey = (id: KeyId) => textOfKeys(KEYS[id].keys[0])
// For a button: its tooltip shows the key and a screen reader says it.
export const keyHint = (id: KeyId) => ({ "data-keys": textOfKey(id), "aria-keyshortcuts": ariaOfKeys(KEYS[id].keys) })
