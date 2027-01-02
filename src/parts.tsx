import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, PencilIcon, SettingsIcon, SmartphoneIcon, UsersIcon } from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { type FormEvent, type ReactNode, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Drawer, DrawerBody, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Editable, startEditing } from "@/editable"
import { say } from "@/lib/actions"
import { checkNames, namesIn, readToken, saveToken } from "@/lib/github"
import { isPlainClick } from "@/lib/issues"
import { keyHint } from "@/lib/keys"
import { boardOf, logOut, useLogin } from "@/lib/login"
import { fillOrder, sortHandle, useSortable } from "@/lib/panel-drag"
import { type Settings, setSettings, SPEEDS, STAYS, THEMES, TINT_COLORS, TINTS, useSettings } from "@/lib/settings"
import { cn } from "@/lib/utils"
import { usePhone } from "@/lib/view"
import { Avatar } from "@/tip"

// What is in a window: its name, then the content, with the same space on every side. `footer` stays below content that scrolls.
export function Frame({ title, action, footer, onBack, className, children }: { title: string; action?: ReactNode; footer?: ReactNode; onBack?: () => void; className?: string; children: ReactNode }) {
  const Title = usePhone() ? DrawerTitle : DialogTitle
  return (
    <>
      <div className="flex min-h-11 shrink-0 items-center gap-1 px-4 md:min-h-12.5 md:px-5 md:pt-3.5">
        {onBack && (
          <Button variant="ghost" size="icon" className="-ml-2 max-md:size-11" aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </Button>
        )}
        <Title className="min-w-0 flex-1 truncate text-base leading-normal">{title}</Title>
        {action}
      </div>
      <DrawerBody className={cn("px-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-5 md:pt-2.5", action ? "pt-4" : "pt-1.5", footer ? "md:pb-1" : "md:pb-5", className)}>{children}</DrawerBody>
      {footer && <div className="flex shrink-0 justify-end gap-2 px-4 pt-3 pb-4 md:px-5 md:pb-5">{footer}</div>}
    </>
  )
}

type PopProps = { title: string; trigger: ReactNode; action?: ReactNode; onBack?: () => void; open?: boolean; onOpenChange?: (open: boolean) => void; align?: "start" | "end"; className?: string; children: ReactNode }

// A popover with a mouse, a drawer on phones.
export function Pop({ title, trigger, action, onBack, open, onOpenChange, align = "end", className, children }: PopProps) {
  const phone = usePhone()
  const back = onBack && (
    <Button variant="ghost" size="icon" className="-ml-2 max-md:size-11" aria-label="Back" onClick={onBack}>
      <ArrowLeftIcon />
    </Button>
  )
  return phone ? (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent aria-describedby={undefined}>
        <DrawerHeader className="min-h-11 flex-row items-center justify-between py-0">
          <div className="flex items-center gap-1">
            {back}
            <DrawerTitle>{title}</DrawerTitle>
          </div>
          {action}
        </DrawerHeader>
        <DrawerBody className="space-y-5 px-4 pb-8">{children}</DrawerBody>
      </DrawerContent>
    </Drawer>
  ) : (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent aria-label={title} align={align} collisionPadding={8} className={cn("max-h-(--radix-popover-content-available-height) space-y-4 overflow-y-auto", className)}>
        {(back || action) && (
          <div className="flex items-center gap-1 text-sm font-medium">
            {back}
            {title}
            {action && <div className="ml-auto">{action}</div>}
          </div>
        )}
        {children}
      </PopoverContent>
    </Popover>
  )
}

type PickProps<T extends string> = { title: string; options: Record<T, string>; value: T; onPick: (v: T) => void }

// One choice out of a few: a list to tap on phones, a select elsewhere.
export function Pick<T extends string>({ title, options, value, onPick }: PickProps<T>) {
  const entries = Object.entries(options) as [T, string][]
  if (usePhone())
    return (
      <div role="radiogroup" aria-label={title}>
        <p className="pb-1 text-xs font-medium text-muted-foreground">{title}</p>
        {entries.map(([id, text]) => (
          <Button key={id} role="radio" aria-checked={id === value} variant="ghost" className="-mx-2 h-11 w-[calc(100%+1rem)] justify-between px-2 font-normal has-[>svg]:px-2" onClick={() => onPick(id)}>
            <span className="truncate">{text}</span>
            {id === value && <CheckIcon />}
          </Button>
        ))}
      </div>
    )
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      {title}
      <Select value={value} onValueChange={(v) => onPick(v as T)}>
        <SelectTrigger aria-label={title} className="max-w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {entries.map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

// A row that leads to a page of its own inside the same popover or drawer.
export function More({ text, onClick, children }: { text: string; onClick: () => void; children?: ReactNode }) {
  return (
    <Button variant="ghost" className="-mx-2 h-11 w-[calc(100%+1rem)] justify-start px-2 font-normal has-[>svg]:px-2 md:h-9" onClick={onClick}>
      {text}
      <span className="ml-auto flex min-w-0 items-center gap-2 text-muted-foreground">{children}</span>
      <ChevronRightIcon className="text-muted-foreground" />
    </Button>
  )
}

const icon = "max-md:size-11"

type SettingsProps = {
  install: (() => void) | null
  board: string
  hasFeed: boolean
  // The accounts are a page of their own inside the settings.
  at: { open: boolean; accounts: boolean }
  onAt: (at: { open: boolean; accounts: boolean }) => void
  onBoard: (board: string) => void
}

export function SettingsMenu({ install, board, hasFeed, at, onAt, onBoard }: SettingsProps) {
  const settings = useSettings()
  const go = (next: string) => {
    onAt({ ...at, open: false })
    onBoard(next)
  }
  return (
    <Pop
      title={at.accounts ? "Accounts" : "Settings"}
      className="w-88"
      onBack={at.accounts ? () => onAt({ open: true, accounts: false }) : undefined}
      open={at.open}
      onOpenChange={(open) => onAt({ open, accounts: !open && at.accounts })}
      trigger={
        <Button variant="ghost" size="icon" className={icon} aria-label="Settings" data-tip="Settings">
          <SettingsIcon />
        </Button>
      }
    >
      {at.accounts ? (
        <>
          <BoardForm key={board} board={board} onBoard={go} />
          {board && hasFeed && (
            <Button variant="secondary" className="w-full max-md:h-11" onClick={() => go("")}>
              Back to the start page
            </Button>
          )}
        </>
      ) : (
        <>
          <More text="Accounts" onClick={() => onAt({ open: true, accounts: true })}>
            {board ? <Faces board={board} /> : <UsersIcon />}
            {board && <span className="truncate">{boardName(board)}</span>}
          </More>
          <Pick title="Theme" options={THEMES} value={settings.theme} onPick={(theme) => setSettings({ theme })} />
          <div className="flex items-center justify-between gap-3 text-sm max-md:flex-col max-md:items-stretch max-md:gap-1">
            <span className="max-md:text-xs max-md:font-medium max-md:text-muted-foreground">New update color</span>
            <div role="radiogroup" aria-label="New update color" className="-mx-1 flex max-md:justify-between">
              {(Object.keys(TINTS) as Settings["tint"][]).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={settings.tint === id}
                  aria-label={TINTS[id]}
                  data-tip={TINTS[id]}
                  onClick={() => setSettings({ tint: id })}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:size-11"
                >
                  <span
                    className={cn("flex size-5 items-center justify-center rounded-full max-md:size-8", id === "off" ? "bg-muted text-muted-foreground" : "text-white", settings.tint === id && "ring-2 ring-foreground ring-offset-2 ring-offset-popover max-md:ring-offset-background dark:max-md:ring-offset-popover")}
                    style={id === "off" ? undefined : { backgroundColor: TINT_COLORS[id] }}
                  >
                    {id === "off" && <span className="h-0.5 w-2.5 -rotate-45 rounded-full bg-current" />}
                  </span>
                </button>
              ))}
            </div>
          </div>
          {settings.tint !== "off" && <Pick title="Color stays" options={STAYS} value={settings.stay} onPick={(stay) => setSettings({ stay })} />}
          <Pick title="Refresh" options={SPEEDS} value={settings.speed} onPick={(speed) => setSettings({ speed })} />
          {install && (
            <Button variant="secondary" className="w-full max-md:h-11" onClick={install}>
              Install as app
            </Button>
          )}
        </>
      )}
    </Pop>
  )
}

const GitHubMark = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className="size-4">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
  </svg>
)

// The account in the header: the way in, or who is logged in.
export function AccountMenu({ onBoard }: { onBoard: (board: string) => void }) {
  const { can, me, manage } = useLogin()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!can) return null
  if (!me)
    return (
      <Button asChild variant="ghost" className="max-md:h-11 max-sm:w-11 max-sm:px-0">
        <a href="/api/login" aria-label="Log in with GitHub">
          <GitHubMark />
          <span className="max-sm:hidden">Log in</span>
        </a>
      </Button>
    )
  async function leave() {
    setBusy(true)
    setFailed(!(await logOut()))
    setBusy(false)
  }
  const row = "-mx-2 h-11 w-[calc(100%+1rem)] justify-start px-2 font-normal md:h-9"
  return (
    <Pop
      title="Account"
      className="w-72"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="ghost" size="icon" className={icon} aria-label={`Account of ${me.login}`} data-tip={me.login}>
          <Avatar login={me.login} path={me.picture} size={24} />
        </Button>
      }
    >
      <div className="flex items-center gap-3">
        <Avatar login={me.login} path={me.picture} size={40} />
        <span className="min-w-0 truncate font-medium">{me.login}</span>
      </div>
      <div>
        <Button
          variant="ghost"
          className={row}
          onClick={() => {
            setOpen(false)
            onBoard(boardOf(me))
          }}
        >
          Your board
        </Button>
        {manage && (
          <Button asChild variant="ghost" className={row}>
            <a href={manage}>Choose repositories</a>
          </Button>
        )}
        <Button variant="ghost" className={row} disabled={busy} onClick={leave}>
          {busy ? "Logging out" : "Log out"}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          No connection, so you are still logged in.
        </p>
      )}
    </Pop>
  )
}

const RECENT = "issues-boards"
function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) ?? "[]")
    return Array.isArray(list) ? list.filter((b) => typeof b === "string" && b) : []
  } catch {
    return []
  }
}

// The names that somebody gave their boards. The address stays the one of the accounts.
const BOARD_NAMES = "issues-board-names"
function readBoardNames(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(BOARD_NAMES) ?? "{}") ?? {}
  } catch {
    return {}
  }
}
const accountsIn = (board: string) => board.split("+").join(", ")
const boardName = (board: string) => readBoardNames()[board] || accountsIn(board)

function SavedBoard({ board, onBoard, item }: { board: string; onBoard: (board: string) => void; item: object }) {
  const [name, setName] = useState(() => boardName(board))
  function save(next: string) {
    const before = name
    const write = (to: string) => {
      const { [board]: _, ...others } = readBoardNames()
      localStorage.setItem(BOARD_NAMES, JSON.stringify(to === accountsIn(board) ? others : { ...others, [board]: to }))
      setName(to)
    }
    write(next)
    say("Board renamed", {
      undo: () => {
        write(before)
        say("Name restored")
      },
    })
  }
  return (
    <div data-board={board} {...item} {...sortHandle} className="flex items-center rounded-md data-dragging:bg-popover data-[dragging=lift]:shadow-lg">
      <Button asChild variant="ghost" className="h-11 min-w-0 flex-1 justify-start gap-2 px-2 font-normal md:h-9">
        <a
          href={`/${board}`}
          onClick={(e) => {
            if (!isPlainClick(e)) return
            e.preventDefault()
            onBoard(board)
          }}
          onKeyDown={(e) => e.key === "F2" && startEditing(e.currentTarget)}
        >
          <Faces board={board} />
          <Editable start="double" className="min-w-0 flex-1 truncate" value={name} label="Name of the board" maxLength={60} onSave={save} />
        </a>
      </Button>
      <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground max-md:size-11" aria-label={`Rename ${name}`} data-tip="Rename" {...keyHint("rename")} onClick={(e) => startEditing(e.currentTarget.parentElement)}>
        <PencilIcon />
      </Button>
    </div>
  )
}

// The names are checked before the board opens, so a typo never leads to an empty page.
export function BoardForm({ board, onBoard, className }: { board: string; onBoard: (board: string) => void; className?: string }) {
  const [names, setNames] = useState(board.split("+").join(", "))
  const [token, setToken] = useState(readToken)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [recent, setRecent] = useState(() => readRecent().filter((b) => b !== board))
  const sort = useSortable({
    items: recent,
    axis: "y",
    labelOf: boardName,
    onReorder(next) {
      localStorage.setItem(RECENT, JSON.stringify(fillOrder(readRecent(), next)))
      setRecent(next)
    },
  })
  const { can, me } = useLogin()
  // A login does everything that a token does.
  const [byHand, setByHand] = useState(!!token)

  async function open(e: FormEvent) {
    e.preventDefault()
    const typed = namesIn(names)
    if (!typed.length) return setError("Type a GitHub username")
    setBusy(true)
    setError("")
    const before = readToken()
    saveToken(token.trim())
    try {
      const next = (await checkNames(typed)).join("+")
      const saved = readRecent()
      // One that is there keeps its place, because the order may be somebody's own.
      if (!saved.includes(next)) localStorage.setItem(RECENT, JSON.stringify([next, ...saved].slice(0, 6)))
      onBoard(next)
    } catch (e) {
      saveToken(before)
      setError((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <form onSubmit={open} className={cn("space-y-4", className)}>
      {can && !me && (
        <div className="space-y-2 pb-2">
          <Button asChild className="w-full max-md:h-11">
            <a href="/api/login">
              <GitHubMark />
              Log in with GitHub
            </a>
          </Button>
          <p className="text-xs text-muted-foreground">Opens the board of your own accounts, where you can change issues. Private repos show after you choose them on GitHub.</p>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="board-names">GitHub username</Label>
        <Input id="board-names" className="max-md:h-11" placeholder="vercel, shadcn-ui" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!!error} aria-describedby={error ? "board-error" : undefined} value={names} onChange={(e) => setNames(e.target.value)} />
      </div>
      {can && !me && !byHand && (
        <Button type="button" variant="link" className="h-auto p-0 text-xs font-normal text-muted-foreground max-md:min-h-11" onClick={() => setByHand(true)}>
          Use a token
        </Button>
      )}
      {!me && (!can || byHand) && (
        <div className="space-y-2">
          <Label htmlFor="board-token">
            Token
            <a href="https://github.com/settings/personal-access-tokens/new?name=Issue%20dashboard&issues=write&actions=write&pull_requests=read&metadata=read" target="_blank" rel="noopener noreferrer" className="ml-auto text-xs font-normal text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Create one
            </a>
          </Label>
          <Input id="board-token" type="password" autoComplete="off" className="max-md:h-11" placeholder="Optional" value={token} onChange={(e) => setToken(e.target.value)} />
          <p className="text-xs text-muted-foreground">Shows your private repos and updates faster. To change issues and run Actions again, it needs Issues and Actions: Read and write. Stays in this browser.</p>
        </div>
      )}
      {error && (
        <p id="board-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full max-md:h-11" disabled={busy}>
        {busy ? "Opening" : "Open"}
      </Button>
      {recent.length > 0 && (
        <div className="-mx-2">
          {sort.live}
          <div {...sort.listProps}>
            {recent.map((b) => (
              <SavedBoard key={b} board={b} onBoard={onBoard} item={sort.itemProps(b)} />
            ))}
          </div>
        </div>
      )}
    </form>
  )
}

function Faces({ board }: { board: string }) {
  return (
    <span className="flex shrink-0 -space-x-1.5">
      {board.split("+").map((name) => (
        <img key={name} src={`https://github.com/${name}.png?size=40`} alt="" loading="lazy" className="size-5 rounded-full bg-foreground/10" />
      ))}
    </span>
  )
}

export function PhoneLink({ url }: { url: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="max-md:hidden" aria-label="Open on your phone" data-tip="Open on your phone">
          <SmartphoneIcon />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Open on your phone</DialogTitle>
          <DialogDescription>Scan once to see your private repos there too.</DialogDescription>
        </DialogHeader>
        <div className="mx-auto rounded-lg bg-white p-4">
          <QRCodeSVG value={url} size={208} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
