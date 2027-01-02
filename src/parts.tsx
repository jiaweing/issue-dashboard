import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, SettingsIcon, SmartphoneIcon, UsersIcon } from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { type FormEvent, type ReactNode, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Drawer, DrawerBody, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { checkNames, namesIn, readToken, saveToken } from "@/lib/github"
import { type Settings, setSettings, SPEEDS, STAYS, THEMES, TINT_COLORS, TINTS, useSettings } from "@/lib/settings"
import { cn } from "@/lib/utils"
import { usePhone } from "@/lib/view"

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
            {board && <span className="truncate">{board.split("+").join(", ")}</span>}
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

const RECENT = "issues-boards"
function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) ?? "[]")
    return Array.isArray(list) ? list.filter((b) => typeof b === "string" && b) : []
  } catch {
    return []
  }
}

// The names are checked before the board opens, so a typo never leads to an empty page.
export function BoardForm({ board, onBoard, className }: { board: string; onBoard: (board: string) => void; className?: string }) {
  const [names, setNames] = useState(board.split("+").join(", "))
  const [token, setToken] = useState(readToken)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [recent] = useState(() => readRecent().filter((b) => b !== board))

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
      localStorage.setItem(RECENT, JSON.stringify([next, ...readRecent().filter((b) => b !== next)].slice(0, 6)))
      onBoard(next)
    } catch (e) {
      saveToken(before)
      setError((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <form onSubmit={open} className={cn("space-y-4", className)}>
      <div className="space-y-2">
        <Label htmlFor="board-names">GitHub username</Label>
        <Input id="board-names" className="max-md:h-11" placeholder="vercel, shadcn-ui" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!!error} aria-describedby={error ? "board-error" : undefined} value={names} onChange={(e) => setNames(e.target.value)} />
      </div>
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
          {recent.map((b) => (
            <Button key={b} variant="ghost" className="h-11 w-full justify-start gap-2 px-2 font-normal md:h-9" onClick={() => onBoard(b)}>
              <Faces board={b} />
              <span className="truncate">{b.split("+").join(", ")}</span>
            </Button>
          ))}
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
